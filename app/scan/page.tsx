import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, Share, Clipboard } from 'react-native';
import { router, Stack } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { extractTextFromPage } from '@/lib/vision-api';

type ScreenState = 'idle' | 'picking' | 'analyzing' | 'result';

export default function ScanPageScreen() {
  const theme = useTheme();
  const [state, setState] = useState<ScreenState>('idle');
  const [extractedText, setExtractedText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  async function pickImage(fromCamera: boolean) {
    setState('picking');
    setErrorMsg('');
    try {
      let result: ImagePicker.ImagePickerResult;
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { setErrorMsg('Permissão de câmera negada.'); setState('idle'); return; }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.9, base64: true });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.9, base64: true });
      }
      if (result.canceled) { setState('idle'); return; }

      setState('analyzing');
      const text = await extractTextFromPage(result.assets[0].base64 ?? '');
      if (!text) { setErrorMsg('Nenhum texto reconhecido. Tente uma foto mais nítida com boa iluminação.'); setState('idle'); return; }
      setExtractedText(text);
      setState('result');
    } catch (e: any) {
      setErrorMsg(e.message ?? 'Erro ao processar imagem');
      setState('idle');
    }
  }

  async function copyText() {
    Clipboard.setString(extractedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function shareText() {
    await Share.share({ message: extractedText });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.navBtn, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <Ionicons name="arrow-back" size={20} color={theme.text} />
        </Pressable>
        <Text variant="heading" weight="bold" style={{ marginLeft: spacing.md }}>Fotografar página</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 100 }}>
        {(state === 'idle' || state === 'picking') && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ fontSize: 48, textAlign: 'center', marginBottom: spacing.md }}>📖</Text>
            <Text variant="heading" weight="semibold" style={{ textAlign: 'center', marginBottom: spacing.sm }}>
              Extrair texto de página
            </Text>
            <Text variant="small" muted style={{ textAlign: 'center', marginBottom: spacing.xl }}>
              Tire uma foto de uma página do livro para extrair o trecho via OCR com IA.
            </Text>
            {errorMsg ? (
              <Text variant="small" style={{ color: '#EF4444', textAlign: 'center', marginBottom: spacing.md }}>{errorMsg}</Text>
            ) : null}
            <Button label="Tirar foto" onPress={() => pickImage(true)} style={{ marginBottom: spacing.sm }} />
            <Button label="Escolher da galeria" variant="secondary" onPress={() => pickImage(false)} />
          </View>
        )}

        {state === 'analyzing' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center' }]}>
            <Text style={{ fontSize: 40, marginBottom: spacing.md }}>✨</Text>
            <ActivityIndicator size="large" color={theme.accent} style={{ marginBottom: spacing.md }} />
            <Text variant="heading" weight="semibold" style={{ marginBottom: spacing.xs }}>Extraindo texto…</Text>
            <Text variant="small" muted>Lendo a página com IA</Text>
          </View>
        )}

        {state === 'result' && (
          <>
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: spacing.md }]}>
              <Text variant="label" muted style={{ marginBottom: spacing.md }}>Texto extraído</Text>
              <Text variant="small" style={{ lineHeight: 22 }}>{extractedText}</Text>
            </View>

            <View style={{ gap: spacing.sm }}>
              <Button
                label={copied ? 'Copiado!' : 'Copiar texto'}
                onPress={copyText}
                style={{ marginBottom: 0 }}
              />
              <Button label="Compartilhar" variant="secondary" onPress={shareText} />
              <Button label="Nova foto" variant="secondary" onPress={() => setState('idle')} />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  navBtn: { width: 40, height: 40, borderRadius: radius.full, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: spacing.xl },
});
