import { Image, StyleSheet, View } from "react-native";
import settingsIcon from "../../assets/icons/settings.png";

export function SettingsIcon() {
  return (
    <View style={styles.outer} pointerEvents="none">
      <View style={styles.inner}>
        <Image source={settingsIcon} style={styles.gear} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gear: {
    height: 25,
    tintColor: "#5f6670",
    width: 25,
  },
  inner: {
    alignItems: "center",
    backgroundColor: "transparent",
    borderRadius: 999,
    height: 37,
    justifyContent: "center",
    width: 37,
  },
  outer: {
    alignItems: "center",
    backgroundColor: "transparent",
    borderRadius: 999,
    height: 46,
    justifyContent: "center",
    width: 46,
  },
});
