import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import core from '../../../modules/secure-core';
import type { Chat } from '../../core/db.ts';
import { act, db, engine, useQuery } from '../../lib/app.ts';
import { QrCode } from '../../ui/QrCode.tsx';
import { Button, Empty, Loading, Notice, Screen, T, useTheme } from '../../ui/kit.tsx';

export default function Verify() {
  const { peer } = useLocalSearchParams<{ peer: string }>(); const t = useTheme(); const [n, bump] = useState(0), [scan, setScan] = useState(false); const [perm, ask] = useCameraPermissions();
  const chat = useQuery(() => db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer), [peer], peer);
  const v = useQuery(async () => { const p = await core.peer(peer); return { ...p, number: p.known ? await core.safetyNumber(peer) : null }; }, [peer, n], peer);
  if (!v || !chat) return <Screen title="Safety number"><Loading /></Screen>;
  if (!v.number) return <Screen title="Safety number"><Empty icon="shield-outline" title="Not ready yet" note="Send or receive a message first." /></Screen>;
  const shown = v.number.digits;
  const approve = async (f: () => Promise<unknown>) => { try { await f(); return true; } catch { Alert.alert('The key just changed again', 'Nothing was approved. Compare the new number before you continue.'); return false; } finally { bump(n + 1); } };
  const mark = (ok: boolean) => approve(async () => { await core.setVerified(peer, ok, shown); if (ok) await act(() => engine.acceptKey(peer, shown)); });
  const scanned = async (data: string) => { setScan(false); if (await core.matchesQr(peer, data)) { if (await mark(true)) Alert.alert('Verified', `You’re talking to the real ${chat.username}.`); } else Alert.alert('These don’t match', 'Make sure you scanned the right phone. If you did, someone may be intercepting your messages. Don’t send anything sensitive.'); };
  if (scan) return <Screen title="Scan their code"><CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => void scanned(r.data)} /></Screen>;
  const g = v.number.digits.match(/.{5}/g)!;
  return <Screen title="Safety number" scroll>
    {v.changed && <Notice>{chat.username}’s security key changed. Usually this means a new phone. Check with them in person or by phone before you continue.</Notice>}
    <View accessible accessibilityLabel="Your QR code for this chat" style={{ alignSelf: 'center', padding: 18, borderRadius: 24, backgroundColor: '#fff' }}><QrCode value={v.number.qr} size={200} /></View>
    <View accessible accessibilityLabel={`Safety number ${g.join(', ')}`} testID="safety" style={{ alignItems: 'center' }}>{[0, 4, 8].map((i) => <T key={i} size={20} style={{ fontFamily: 'monospace', letterSpacing: 1 }}>{g.slice(i, i + 4).join('  ')}</T>)}</View>
    <T dim style={{ textAlign: 'center' }}>Open this screen on both phones. If the numbers match, nobody is in between.</T>
    {v.verified && <T bold color={t.calm} style={{ textAlign: 'center' }}>Verified</T>}
    <Button title="Scan their code" onPress={async () => { if (perm?.granted || (await ask()).granted) setScan(true); else Alert.alert('Camera is off', 'Allow camera access in system settings, or compare the numbers instead.'); }} />
    {v.verified ? <Button kind="quiet" title="Remove verified mark" onPress={() => void mark(false)} /> : <Button kind="quiet" title="The numbers match" onPress={() => void mark(true)} />}
    {v.changed && <Button kind="danger" title="Continue without checking" onPress={() => Alert.alert('Continue without checking?', 'If someone is intercepting this chat, they could read your new messages.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Continue', style: 'destructive', onPress: () => void approve(() => act(() => engine.acceptKey(peer, shown))) }])} />}
  </Screen>;
}
