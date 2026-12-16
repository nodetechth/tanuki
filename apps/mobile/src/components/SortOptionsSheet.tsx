import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { colors, fonts } from "../theme";

export type SortOption<Value extends string> = {
  label: string;
  value: Value;
};

export type SortOptionGroup<Value extends string> = {
  label?: string;
  options: SortOption<Value>[];
};

type SortOptionsSheetProps<Value extends string> = {
  groups: SortOptionGroup<Value>[];
  onClose: () => void;
  onSelect: (value: Value) => void;
  selectedValue: Value;
  title: string;
  visible: boolean;
};

export function SortOptionsSheet<Value extends string>({
  groups,
  onClose,
  onSelect,
  selectedValue,
  title,
  visible,
}: SortOptionsSheetProps<Value>) {
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.root}>
        <Pressable accessibilityLabel="並び替えを閉じる" onPress={onClose} style={styles.backdrop} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>
          {groups.map((group, groupIndex) => (
            <View key={group.label ?? `group-${groupIndex}`} style={styles.group}>
              {group.label ? <Text style={styles.groupLabel}>{group.label}</Text> : null}
              <View style={styles.optionStack}>
                {group.options.map((option) => {
                  const selected = option.value === selectedValue;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      key={option.value}
                      onPress={() => {
                        onSelect(option.value);
                        onClose();
                      }}
                      style={[styles.option, selected ? styles.optionSelected : null]}
                    >
                      <Text style={[styles.optionText, selected ? styles.optionTextSelected : null]}>
                        {option.label}
                      </Text>
                      {selected ? <Text style={styles.check}>✓</Text> : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(23, 32, 47, 0.28)",
  },
  check: {
    color: colors.blue,
    fontSize: 18,
    fontWeight: "400",
  },
  closeButton: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  closeText: {
    color: colors.muted,
    fontSize: 22,
    fontWeight: "400",
    lineHeight: 24,
  },
  group: {
    gap: 10,
  },
  groupLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  option: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 54,
    paddingHorizontal: 16,
  },
  optionSelected: {
    backgroundColor: colors.surfaceBlue,
    borderColor: "#c6e0ff",
  },
  optionStack: {
    gap: 8,
  },
  optionText: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "400",
  },
  optionTextSelected: {
    color: colors.blue,
  },
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    gap: 18,
    paddingBottom: 32,
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.ja,
    fontSize: 20,
    fontWeight: "400",
  },
});
