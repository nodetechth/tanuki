import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import favoriteIcon from "../../assets/icons/favorite.png";
import sortIcon from "../../assets/icons/sort.png";

import { SettingsIcon } from "./SettingsIcon";
import { colors, fonts } from "../theme";

type ListHeaderProps = {
  activeCategory: string;
  categories: string[];
  favoriteFirst: boolean;
  onCategoryChange: (category: string) => void;
  onOpenSettings: () => void;
  onSortPress: () => void;
  onToggleFavoriteFirst: () => void;
  sortLabel: string;
  title: string;
};

export function ListHeader({
  activeCategory,
  categories,
  favoriteFirst,
  onCategoryChange,
  onOpenSettings,
  onSortPress,
  onToggleFavoriteFirst,
  sortLabel,
  title,
}: ListHeaderProps) {
  return (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: favoriteFirst }}
            onPress={onToggleFavoriteFirst}
            style={[styles.iconButton, favoriteFirst ? styles.iconButtonActive : null]}
          >
            <Image
              resizeMode="contain"
              source={favoriteIcon}
              style={[styles.headerIcon, favoriteFirst ? styles.headerIconActive : null]}
            />
          </Pressable>
          <Pressable
            accessibilityLabel={sortLabel}
            accessibilityRole="button"
            onPress={onSortPress}
            style={styles.iconButton}
          >
            <Image resizeMode="contain" source={sortIcon} style={styles.headerIcon} />
          </Pressable>
          <Pressable
            accessibilityLabel="設定を開く"
            accessibilityRole="button"
            onPress={onOpenSettings}
            style={styles.iconButton}
          >
            <SettingsIcon />
          </Pressable>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={styles.categoryRow}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {categories.map((category) => {
          const isActive = category === activeCategory;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              key={category}
              onPress={() => onCategoryChange(category)}
              style={[styles.categoryButton, isActive ? styles.categoryButtonActive : null]}
            >
              <Text style={[styles.categoryText, isActive ? styles.categoryTextActive : null]}>
                {category}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  categoryButton: {
    borderBottomColor: "transparent",
    borderBottomWidth: 3,
    minHeight: 44,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  categoryButtonActive: {
    borderBottomColor: colors.blue,
  },
  categoryRow: {
    gap: 12,
    paddingTop: 18,
  },
  categoryText: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "400",
  },
  categoryTextActive: {
    color: colors.text,
  },
  header: {
    backgroundColor: colors.surface,
    borderBottomColor: colors.line,
    borderBottomWidth: 1,
    marginHorizontal: -18,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  iconButton: {
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    height: 46,
    justifyContent: "center",
    width: 46,
  },
  iconButtonActive: {
    backgroundColor: "#fff3f3",
    borderColor: "#ffc9c9",
  },
  headerIcon: {
    height: 25,
    tintColor: colors.muted,
    width: 25,
  },
  headerIconActive: {
    tintColor: "#ff4b4b",
  },
  title: {
    color: colors.text,
    fontFamily: fonts.en,
    fontSize: 28,
    fontWeight: "400",
    letterSpacing: 0,
  },
  titleRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
});
