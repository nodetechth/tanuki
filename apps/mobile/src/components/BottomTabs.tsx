import { Image, Pressable, StyleSheet, View } from "react-native";
import homeIcon from "../../assets/icons/home.png";
import listeningIcon from "../../assets/icons/listening.png";
import searchIcon from "../../assets/icons/search.png";
import shadowingIcon from "../../assets/icons/shadowing.png";

import { colors } from "../theme";
import type { TabId } from "../types";

const tabs: Array<{ id: TabId; label: string }> = [
  { id: "home", label: "ホーム" },
  { id: "shadowing", label: "シャドーイング" },
  { id: "listening", label: "リスニング" },
  { id: "search", label: "検索" },
];

const tabIcons: Record<TabId, number> = {
  home: homeIcon,
  listening: listeningIcon,
  search: searchIcon,
  shadowing: shadowingIcon,
};

type BottomTabsProps = {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
};

export function BottomTabs({ activeTab, onChange }: BottomTabsProps) {
  return (
    <View style={styles.tabBar}>
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <Pressable
            accessibilityLabel={tab.label}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            key={tab.id}
            onPress={() => onChange(tab.id)}
            style={[styles.tabButton, isActive ? styles.tabButtonActive : null]}
          >
            {isActive ? <View style={styles.activePill} /> : null}
            <TabIcon active={isActive} id={tab.id} />
          </Pressable>
        );
      })}
    </View>
  );
}

function TabIcon({ active, id }: { active: boolean; id: TabId }) {
  return (
    <Image
      resizeMode="contain"
      source={tabIcons[id]}
      style={[styles.tabIcon, { tintColor: active ? "#ffffff" : colors.muted }]}
    />
  );
}

const styles = StyleSheet.create({
  tabBar: {
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderColor: colors.line,
    borderRadius: 32,
    borderWidth: 1,
    bottom: 24,
    flexDirection: "row",
    gap: 0,
    left: 18,
    paddingHorizontal: 10,
    paddingVertical: 10,
    position: "absolute",
    right: 18,
    shadowColor: "#214878",
    shadowOffset: { height: 14, width: 0 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
  },
  tabButton: {
    alignItems: "center",
    borderRadius: 28,
    flex: 1,
    justifyContent: "center",
    minHeight: 56,
    paddingHorizontal: 4,
  },
  tabButtonActive: {
    backgroundColor: "transparent",
  },
  activePill: {
    backgroundColor: colors.blue,
    borderRadius: 28,
    bottom: 0,
    left: 2,
    position: "absolute",
    right: 2,
    top: 0,
  },
  tabIcon: {
    height: 30,
    width: 30,
  },
});
