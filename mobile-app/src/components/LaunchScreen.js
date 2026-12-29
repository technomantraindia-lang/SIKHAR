import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as SplashScreen from 'expo-splash-screen';
import { colors } from '../theme';

const MIN_MS = 1500;
const useNativeDriver = Platform.OS !== 'web';

// Sizes follow the artwork in assets/: the swoosh sits exactly where it does in the full logo.
const LOGO_W = 264;
const LOGO_H = LOGO_W * (510 / 1830);
const SWOOSH = { left: LOGO_W * (750 / 1830), top: LOGO_W * (420 / 1830), width: LOGO_W * (1080 / 1830), height: LOGO_W * (60 / 1830) };

/** Logo screen shown while the app loads. The logo's swoosh is the progress line. */
export default function LaunchScreen({ ready }) {
  const [gone, setGone] = useState(false);
  const shownAt = useRef(Date.now());
  const intro = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (gone) return undefined;
    let loop;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then(reduced => {
      if (cancelled) return;
      if (reduced) {
        intro.setValue(1);
        sweep.setValue(1);
        return;
      }
      Animated.timing(intro, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver }).start();
      loop = Animated.loop(Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1000, easing: Easing.inOut(Easing.cubic), useNativeDriver }),
        Animated.delay(250),
        Animated.timing(sweep, { toValue: 2, duration: 600, easing: Easing.in(Easing.cubic), useNativeDriver })
      ]));
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [gone, intro, sweep]);

  useEffect(() => {
    if (!ready) {
      shownAt.current = Date.now();
      fade.setValue(1);
      setGone(false);
      return undefined;
    }
    const wait = Math.max(0, MIN_MS - (Date.now() - shownAt.current));
    const timer = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver }).start(({ finished }) => finished && setGone(true));
    }, wait);
    return () => clearTimeout(timer);
  }, [ready, fade]);

  if (gone) return null;

  // The window slides right while the artwork slides left, so the swoosh is uncovered in place.
  const { width } = SWOOSH;
  const window = sweep.interpolate({ inputRange: [0, 1, 2], outputRange: [-width, 0, width] });
  const artwork = sweep.interpolate({ inputRange: [0, 1, 2], outputRange: [width, 0, -width] });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, s.page, { opacity: fade, pointerEvents: ready ? 'none' : 'auto' }]}
      onLayout={() => SplashScreen.hideAsync().catch(() => {})}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Sikhar Fleet"
    >
      <Image source={require('../../assets/night-road.jpg')} style={s.photo} resizeMode="cover" />
      <LinearGradient colors={[colors.night, 'rgba(6,18,39,0.72)', 'rgba(6,18,39,0.35)', colors.night]} locations={[0, 0.42, 0.72, 1]} style={StyleSheet.absoluteFill} />
      <Animated.View style={[s.logo, { opacity: intro, transform: [{ translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
        <Image source={require('../../assets/logo-white-words.png')} style={s.words} resizeMode="contain" />
        <Animated.View style={[s.swoosh, { transform: [{ translateX: window }] }]}>
          <Animated.View style={{ transform: [{ translateX: artwork }] }}>
            <Image source={require('../../assets/logo-swoosh.png')} style={s.swooshArt} resizeMode="stretch" />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  page: { backgroundColor: colors.night, alignItems: 'center', justifyContent: 'center' },
  photo: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  logo: { width: LOGO_W, height: LOGO_H, marginBottom: 150 },
  words: { width: LOGO_W, height: LOGO_H },
  swoosh: { position: 'absolute', overflow: 'hidden', ...SWOOSH },
  swooshArt: { width: SWOOSH.width, height: SWOOSH.height }
});
