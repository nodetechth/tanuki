import type { Metadata } from "next";
import { AdminContentDashboard } from "./AdminContentDashboard";

export const metadata: Metadata = {
  title: "教材管理 | tanuki",
  description: "リスニング/シャドーイング教材の記事作成、音声生成、DB投入を管理します。",
};

export default function AdminContentPage() {
  return <AdminContentDashboard />;
}
