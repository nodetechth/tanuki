import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";

type SectionCardProps = {
  children: ReactNode;
  eyebrow?: string;
  right?: ReactNode;
  title: string;
};

export function SectionCard({ children, right, title }: SectionCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        {right ? <View style={styles.headerRight}>{right}</View> : null}
      </View>
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    marginTop: 14,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 14,
    padding: 18,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
  },
  headerRight: {
    flexShrink: 0,
  },
  title: {
    color: colors.text,
    flex: 1,
    fontSize: 22,
    fontWeight: "400",
    lineHeight: 29,
  },
});
