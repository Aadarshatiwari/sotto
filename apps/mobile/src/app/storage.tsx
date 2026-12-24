import { Paths } from 'expo-file-system';
import { View } from 'react-native';
import { engine, useQuery } from '../lib/app.ts';
import { ask } from '../ui/Dialog.tsx';
import { Empty, Group, Loading, Row, Screen, T, bytes, useTheme } from '../ui/kit.tsx';

export default function Storage() {
  const t = useTheme(); const list = useQuery(() => engine.usage(), []); if (!list) return <Screen title="Storage"><Loading /></Screen>;
  if (!list.length) return <Screen title="Storage"><Empty icon="folder-open-outline" title="No files yet" note={`Photos and files you exchange will be listed here. ${bytes(Paths.availableDiskSpace)} is free on this phone.`} /></Screen>;
  const used = list.reduce((n, c) => n + c.bytes, 0), free = Paths.availableDiskSpace;
  return <Screen title="Storage" scroll><View style={{ padding: 22, gap: 14, borderRadius: 26, backgroundColor: t.raised }}><View><T size={40} weight="700">{bytes(used)}</T><T dim>used by files in Sotto</T></View><View style={{ height: 10, borderRadius: 5, overflow: 'hidden', flexDirection: 'row', backgroundColor: t.high }}><View style={{ minWidth: 10, borderRadius: 5, backgroundColor: t.accent, width: `${Math.min(100, (used / (used + free)) * 100)}%` }} /></View><T size={14.5} dim>{bytes(free)} free on this phone</T></View>
    <Group title="By chat" note="Clearing removes files from this phone only. Messages stay.">{list.map((c) => <Row key={c.peer} title={c.username} note={`${bytes(c.bytes)} in ${c.files} ${c.files === 1 ? 'file' : 'files'}. Tap to clear.`} onPress={() => ask(`Clear files with ${c.username}?`, 'Files are deleted from this phone. The server no longer has a copy, so they can’t be downloaded again. Messages stay.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear files', style: 'destructive', onPress: () => void engine.clearMedia(c.peer) }])} />)}</Group>
  </Screen>;
}
