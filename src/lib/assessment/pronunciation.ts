import { hasAzureSpeechEnv } from "@/lib/env";
import type { PronunciationAssessment } from "@/lib/types";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function clampScore(score: number) {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function demoAssessment(referenceText: string, duration: number): PronunciationAssessment {
  const words = referenceText.replace(/[.,]/g, "").split(/\s+/).filter(Boolean);
  const expectedDuration = Math.max(18, words.length * 0.55);
  const pacePenalty = Math.min(14, Math.abs(duration - expectedDuration) * 1.1);
  const base = 86 - pacePenalty;

  return {
    accuracyScore: clampScore(base + 2),
    fluencyScore: clampScore(base - 4),
    completenessScore: clampScore(92 - Math.max(0, expectedDuration - duration) * 0.8),
    pronunciationScore: clampScore(base),
    words: words.map((word, index) => ({
      word,
      accuracyScore: clampScore(base + ((index % 5) - 2) * 3),
      errorType: index % 7 === 0 ? "Mispronunciation" : undefined,
    })),
    rawJson: {
      mode: "demo",
      note: "AZURE_SPEECH_KEY / AZURE_SPEECH_REGION が未設定のためデモ評価です。",
    },
  };
}

type AzureWord = {
  Word?: string;
  PronunciationAssessment?: {
    AccuracyScore?: number;
    ErrorType?: string;
  };
  Phonemes?: Array<{
    Phoneme?: string;
    PronunciationAssessment?: {
      AccuracyScore?: number;
    };
  }>;
};

type AzureRawJson = {
  NBest?: Array<{
    Words?: AzureWord[];
  }>;
};

function parseAzureWords(rawJson: unknown) {
  const raw = rawJson as AzureRawJson;
  const words = raw.NBest?.[0]?.Words ?? [];

  return words.map((word) => ({
    word: word.Word ?? "",
    accuracyScore: clampScore(word.PronunciationAssessment?.AccuracyScore ?? 0),
    errorType: word.PronunciationAssessment?.ErrorType,
    phonemes: word.Phonemes?.map((phoneme) => ({
      phoneme: phoneme.Phoneme ?? "",
      accuracyScore: clampScore(
        phoneme.PronunciationAssessment?.AccuracyScore ?? 0,
      ),
    })).filter((phoneme) => phoneme.phoneme),
  })).filter((word) => word.word);
}

type CafLinearPcm = {
  bitsPerSample: number;
  channels: number;
  isBigEndian: boolean;
  isFloat: boolean;
  pcmData: Buffer;
  sampleRate: number;
};

function readInt64BEAsNumber(buffer: Buffer, offset: number) {
  const value = buffer.readBigInt64BE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("録音ファイルが大きすぎるため処理できません。");
  }
  return Number(value);
}

function writeAscii(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function encodePcmWav(input: CafLinearPcm) {
  const bytesPerSample = input.bitsPerSample / 8;
  const blockAlign = input.channels * bytesPerSample;
  const byteRate = input.sampleRate * blockAlign;
  const buffer = new ArrayBuffer(44 + input.pcmData.length);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + input.pcmData.length, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, input.channels, true);
  view.setUint32(24, input.sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, input.bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, input.pcmData.length, true);
  new Uint8Array(buffer, 44).set(input.pcmData);

  return Buffer.from(buffer);
}

function parseCafLinearPcm(buffer: Buffer): CafLinearPcm | null {
  if (buffer.subarray(0, 4).toString("ascii") !== "caff") {
    return null;
  }

  let offset = 8;
  let descriptor: Omit<CafLinearPcm, "pcmData"> | null = null;
  let pcmData: Buffer | null = null;

  while (offset + 12 <= buffer.length) {
    const chunkType = buffer.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = readInt64BEAsNumber(buffer, offset + 4);
    const chunkStart = offset + 12;
    const chunkEnd = chunkSize < 0 ? buffer.length : chunkStart + chunkSize;

    if (chunkEnd > buffer.length) {
      throw new Error("録音データを読み込めませんでした。もう一度録音してください。");
    }

    if (chunkType === "desc") {
      const formatId = buffer.subarray(chunkStart + 8, chunkStart + 12).toString("ascii");
      if (formatId !== "lpcm") {
        return null;
      }
      const formatFlags = buffer.readUInt32BE(chunkStart + 12);
      descriptor = {
        bitsPerSample: buffer.readUInt32BE(chunkStart + 36),
        channels: buffer.readUInt32BE(chunkStart + 32),
        isBigEndian: Boolean(formatFlags & 2),
        isFloat: Boolean(formatFlags & 1),
        sampleRate: buffer.readDoubleBE(chunkStart),
      };
    }

    if (chunkType === "data") {
      // CAF data chunks start with a 4-byte edit count before the PCM bytes.
      pcmData = buffer.subarray(chunkStart + 4, chunkEnd);
    }

    offset = chunkEnd;
  }

  if (!descriptor || !pcmData) {
    throw new Error("録音データを読み込めませんでした。もう一度録音してください。");
  }
  if (descriptor.isFloat || descriptor.bitsPerSample !== 16) {
    throw new Error("録音形式が添削に対応していません。アプリを更新してから、もう一度録音してください。");
  }
  if (descriptor.isBigEndian) {
    const swapped = Buffer.from(pcmData);
    for (let index = 0; index + 1 < swapped.length; index += 2) {
      const first = swapped[index];
      swapped[index] = swapped[index + 1];
      swapped[index + 1] = first;
    }
    pcmData = swapped;
  }

  return {
    ...descriptor,
    pcmData,
  };
}

function parseWavLinearPcm(buffer: Buffer): CafLinearPcm | null {
  if (
    buffer.subarray(0, 4).toString("ascii") !== "RIFF" ||
    buffer.subarray(8, 12).toString("ascii") !== "WAVE"
  ) {
    return null;
  }

  let offset = 12;
  let descriptor: Omit<CafLinearPcm, "pcmData"> | null = null;
  let pcmData: Buffer | null = null;

  while (offset + 8 <= buffer.length) {
    const chunkType = buffer.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;

    if (chunkEnd > buffer.length) {
      throw new Error("録音データを読み込めませんでした。もう一度録音してください。");
    }

    if (chunkType === "fmt ") {
      const audioFormat = buffer.readUInt16LE(chunkStart);
      descriptor = {
        bitsPerSample: buffer.readUInt16LE(chunkStart + 14),
        channels: buffer.readUInt16LE(chunkStart + 2),
        isBigEndian: false,
        isFloat: audioFormat === 3,
        sampleRate: buffer.readUInt32LE(chunkStart + 4),
      };
      if (audioFormat !== 1) {
        return null;
      }
    }

    if (chunkType === "data") {
      pcmData = buffer.subarray(chunkStart, chunkEnd);
    }

    offset = chunkEnd + (chunkSize % 2);
  }

  if (!descriptor || !pcmData) {
    throw new Error("録音データを読み込めませんでした。もう一度録音してください。");
  }
  if (descriptor.isFloat || descriptor.bitsPerSample !== 16) {
    return null;
  }

  return {
    ...descriptor,
    pcmData,
  };
}

function isM4aLike(buffer: Buffer) {
  return buffer.subarray(4, 8).toString("ascii") === "ftyp";
}

async function convertWithAfconvert(buffer: Buffer, extension: "caf" | "m4a" | "wav") {
  const id = randomUUID();
  const inputPath = path.join(tmpdir(), `tanuki-${id}.${extension}`);
  const outputPath = path.join(tmpdir(), `tanuki-${id}.wav`);

  try {
    await writeFile(inputPath, buffer);
    await execFileAsync("/usr/bin/afconvert", [
      inputPath,
      outputPath,
      "-f",
      "WAVE",
      "-d",
      "LEI16@16000",
      "-c",
      "1",
    ]);
    return await readFile(outputPath);
  } catch {
    throw new Error("録音形式を添削用に変換できませんでした。もう一度録音してから試してください。");
  } finally {
    await Promise.allSettled([unlink(inputPath), unlink(outputPath)]);
  }
}

async function normalizeAudioBufferForAzure(buffer: Buffer) {
  const header = buffer.subarray(0, 4).toString("ascii");
  if (header === "RIFF") {
    const wav = parseWavLinearPcm(buffer);
    if (wav) {
      return encodePcmWav(wav);
    }
    return convertWithAfconvert(buffer, "wav");
  }

  const caf = parseCafLinearPcm(buffer);
  if (caf) {
    return encodePcmWav(caf);
  }
  if (header === "caff") {
    return convertWithAfconvert(buffer, "caf");
  }
  if (isM4aLike(buffer)) {
    return convertWithAfconvert(buffer, "m4a");
  }

  throw new Error("録音形式が添削に対応していません。アプリを更新してから、もう一度録音してください。");
}

export async function assessPronunciation(input: {
  audioUrl: string;
  referenceText: string;
  duration: number;
}): Promise<PronunciationAssessment> {
  if (!hasAzureSpeechEnv() || !input.audioUrl.startsWith("http")) {
    return demoAssessment(input.referenceText, input.duration);
  }

  const sdk = await import("microsoft-cognitiveservices-speech-sdk");
  const audioResponse = await fetch(input.audioUrl);
  if (!audioResponse.ok) {
    throw new Error("Failed to fetch uploaded audio for Azure assessment");
  }

  const audioBuffer = await normalizeAudioBufferForAzure(Buffer.from(await audioResponse.arrayBuffer()));
  const speechConfig = sdk.SpeechConfig.fromSubscription(
    process.env.AZURE_SPEECH_KEY!,
    process.env.AZURE_SPEECH_REGION!,
  );
  speechConfig.speechRecognitionLanguage = "en-US";

  const pronunciationConfig = new sdk.PronunciationAssessmentConfig(
    input.referenceText,
    sdk.PronunciationAssessmentGradingSystem.HundredMark,
    sdk.PronunciationAssessmentGranularity.Phoneme,
    true,
  );

  const audioConfig = sdk.AudioConfig.fromWavFileInput(audioBuffer);
  const recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);
  pronunciationConfig.applyTo(recognizer);

  const result = await new Promise<InstanceType<typeof sdk.SpeechRecognitionResult>>(
    (resolve, reject) => {
      recognizer.recognizeOnceAsync(
        (speechResult) => {
          recognizer.close();
          resolve(speechResult);
        },
        (error) => {
          recognizer.close();
          reject(new Error(String(error)));
        },
      );
    },
  );

  const assessment = sdk.PronunciationAssessmentResult.fromResult(result);
  const rawJson = result.properties.getProperty(
    sdk.PropertyId.SpeechServiceResponse_JsonResult,
  );
  const parsedRawJson = rawJson ? JSON.parse(rawJson) : assessment;

  return {
    accuracyScore: clampScore(assessment.accuracyScore),
    fluencyScore: clampScore(assessment.fluencyScore),
    completenessScore: clampScore(assessment.completenessScore),
    pronunciationScore: clampScore(assessment.pronunciationScore),
    words: parseAzureWords(parsedRawJson),
    rawJson: parsedRawJson,
  };
}
