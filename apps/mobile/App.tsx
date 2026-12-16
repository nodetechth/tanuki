import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  Inter_900Black,
} from "@expo-google-fonts/inter";
import {
  IBMPlexSansJP_400Regular,
  IBMPlexSansJP_500Medium,
  IBMPlexSansJP_600SemiBold,
  IBMPlexSansJP_700Bold,
} from "@expo-google-fonts/ibm-plex-sans-jp";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";

import { BottomTabs } from "./src/components/BottomTabs";
import { SettingsSheet } from "./src/components/SettingsSheet";
import { useAuth } from "./src/hooks/useAuth";
import { useOnboarding } from "./src/hooks/useOnboarding";
import { initializeStudyReminderNotifications } from "./src/lib/studyReminder";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ListeningScreen } from "./src/screens/ListeningScreen";
import { OnboardingScreen } from "./src/screens/OnboardingScreen";
import { SearchScreen } from "./src/screens/SearchScreen";
import { ShadowingScreen } from "./src/screens/ShadowingScreen";
import { colors, fonts } from "./src/theme";
import type { TabId } from "./src/types";

export default function App() {
  configureDefaultFonts();
  const [fontsLoaded] = useFonts({
    [fonts.en]: Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    Inter_900Black,
    [fonts.ja]: IBMPlexSansJP_400Regular,
    IBMPlexSansJP_500Medium,
    IBMPlexSansJP_600SemiBold,
    IBMPlexSansJP_700Bold,
  });
  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [wordLookupRequest, setWordLookupRequest] = useState<{
    id: number;
    returnTab: TabId;
    word: string;
  } | null>(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [dueReviewRequest, setDueReviewRequest] = useState<{ id: number } | null>(null);
  const [articleOpenRequest, setArticleOpenRequest] = useState<{
    articleId: string;
    id: number;
    tab: "shadowing" | "listening";
  } | null>(null);
  const auth = useAuth();
  const onboarding = useOnboarding(auth.user);
  const shouldShowOnboarding = auth.passwordRecovery || (!onboarding.loading && !onboarding.completed);

  useEffect(() => {
    void initializeStudyReminderNotifications();
  }, []);
  const openSettings = () => setSettingsVisible(true);
  const handleTabChange = (tab: TabId) => {
    if (tab === "search") {
      setWordLookupRequest(null);
      setSearchResetKey((value) => value + 1);
    }
    setActiveTab(tab);
  };
  const openSearchWord = (word: string) => {
    setWordLookupRequest({ id: Date.now(), returnTab: activeTab, word });
    setActiveTab("search");
  };

  if (!fontsLoaded) {
    return <SafeAreaView style={styles.safeArea} />;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.shell}>
        {shouldShowOnboarding ? (
          <OnboardingScreen auth={auth} onboarding={onboarding} />
        ) : (
          <>
            <View style={[styles.tabPane, activeTab === "home" ? null : styles.tabPaneHidden]}>
              <HomeScreen
                auth={auth}
                onOpenSettings={openSettings}
                onStartPractice={() => setActiveTab("shadowing")}
                onOpenRecommendedArticle={(tab, articleId) => {
                  setArticleOpenRequest({ articleId, id: Date.now(), tab });
                  setActiveTab(tab);
                }}
                onStartWordReview={() => {
                  setDueReviewRequest({ id: Date.now() });
                  setActiveTab("search");
                }}
                visible={activeTab === "home"}
              />
            </View>
            <View style={[styles.tabPane, activeTab === "shadowing" ? null : styles.tabPaneHidden]}>
              <ShadowingScreen
                accessToken={auth.session?.access_token}
                openRequest={articleOpenRequest?.tab === "shadowing" ? articleOpenRequest : null}
                onOpenSettings={openSettings}
                onOpenWordDetail={openSearchWord}
              />
            </View>
            <View style={[styles.tabPane, activeTab === "listening" ? null : styles.tabPaneHidden]}>
              <ListeningScreen
                accessToken={auth.session?.access_token}
                openRequest={articleOpenRequest?.tab === "listening" ? articleOpenRequest : null}
                onOpenSettings={openSettings}
                onOpenWordDetail={openSearchWord}
              />
            </View>
            <View style={[styles.tabPane, activeTab === "search" ? null : styles.tabPaneHidden]}>
              <SearchScreen
                dueReviewRequest={dueReviewRequest}
                key={searchResetKey}
                initialLookup={wordLookupRequest ? { id: wordLookupRequest.id, word: wordLookupRequest.word } : null}
                onExternalBack={
                  wordLookupRequest
                    ? () => {
                        setActiveTab(wordLookupRequest.returnTab);
                        setWordLookupRequest(null);
                      }
                    : undefined
                }
                onOpenSettings={openSettings}
                profile={onboarding.profile}
                userId={auth.user?.id ?? null}
              />
            </View>
            <BottomTabs activeTab={activeTab} onChange={handleTabChange} />
            <SettingsSheet
              auth={auth}
              onboarding={onboarding}
              onClose={() => setSettingsVisible(false)}
              visible={settingsVisible}
            />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

let defaultFontsConfigured = false;

function configureDefaultFonts() {
  if (defaultFontsConfigured) {
    return;
  }
  defaultFontsConfigured = true;
  const textComponent = Text as typeof Text & { defaultProps?: { style?: unknown } };
  const textInputComponent = TextInput as typeof TextInput & { defaultProps?: { style?: unknown } };
  textComponent.defaultProps = textComponent.defaultProps ?? {};
  textComponent.defaultProps.style = [textComponent.defaultProps.style, styles.defaultText];
  textInputComponent.defaultProps = textInputComponent.defaultProps ?? {};
  textInputComponent.defaultProps.style = [textInputComponent.defaultProps.style, styles.defaultTextInput];
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.appBackground,
    flex: 1,
  },
  shell: {
    flex: 1,
  },
  tabPane: {
    flex: 1,
  },
  tabPaneHidden: {
    display: "none",
  },
  defaultText: {
    fontFamily: fonts.ja,
  },
  defaultTextInput: {
    fontFamily: fonts.ja,
  },
});
