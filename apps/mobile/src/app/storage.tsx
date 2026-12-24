import { Paths } from 'expo-file-system';
import { Alert } from 'react-native';
import { engine, useQuery } from '../lib/app.ts';
import { Empty, Loading, Row, Screen, T, bytes } from '../ui/kit.tsx';

export default function Storage() {
  const list = useQuery(() => engine.usage(), []); if (!list) return <Screen title="Storage"><Loading /></Screen>;
  if (!list.length) return <Screen title="Storage"><Empty icon="folder-open-outline" title="No files yet" note={`Photos and files you exchange will be listed here. ${bytes(Paths.availableDiskSpace)} is free on this phone.`} /></Screen>;
  return <Screen title="Storage" scroll><T size={30} bold>{bytes(list.reduce((n, c) => n + c.bytes, 0))}</T><T dim>used by files in Sotto. {bytes(Paths.availableDiskSpace)} free on this phone.</T>
    {list.map((c) => <Row key={c.peer} icon="person-outline" title={c.username} note={`${bytes(c.bytes)} in ${c.files} ${c.files === 1 ? 'file' : 'files'}. Tap to clear.`} onPress={() => Alert.alert(`Clear files with ${c.username}?`, 'Files are deleted from this phone. The server no longer has a copy, so they can’t be downloaded again. Messages stay.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear files', style: 'destructive', onPress: () => void engine.clearMedia(c.peer) }])} />)}
  </Screen>;
}
