import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { load } from './db';

// Ekran her öne geldiğinde veriyi yeniden okur; ikinci değer elle yenilemek için.
export function useData() {
  const [data, setData] = useState(load);
  useFocusEffect(useCallback(() => setData(load()), []));
  return [data, () => setData(load())] as const;
}
