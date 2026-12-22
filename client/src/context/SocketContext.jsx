import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { tokenStore } from '../services/api';
import { useAuth } from './AuthContext';

const SocketContext = createContext({ connected: false });

/** Which cached queries to refresh when the server announces a change in a topic. */
const TOPIC_KEYS = {
  inventory: [['inventory'], ['analytics'], ['lookup'], ['dashboard']],
  po: [['po'], ['analytics'], ['lookup'], ['dashboard'], ['dispatch']],
  dispatch: [['dispatch'], ['po'], ['analytics'], ['dashboard'], ['inventory', 'fg']],
  production: [['production'], ['po'], ['analytics'], ['dashboard'], ['inventory', 'fg']],
  quality: [['quality'], ['production'], ['po'], ['analytics'], ['dashboard']],
  purchase: [['purchase'], ['analytics']],
  import: [['imports']],
};

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!user) return undefined;
    const s = io({ path: '/socket.io', auth: { token: tokenStore.get() }, transports: ['websocket', 'polling'] });
    ref.current = s;
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('change', (evt) => {
      for (const key of TOPIC_KEYS[evt.topic] || []) qc.invalidateQueries({ queryKey: key });
    });
    s.on('notification', (n) => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      const fn = n.severity === 'CRITICAL' || n.severity === 'HIGH' ? toast.error : n.severity === 'MEDIUM' ? toast.warning : toast.info;
      if (n.severity !== 'INFO') fn(n.title, { description: n.message?.slice(0, 140) });
    });
    s.on('alert', () => qc.invalidateQueries({ queryKey: ['alerts'] }));
    return () => { s.disconnect(); ref.current = null; };
  }, [user, qc]);

  return <SocketContext.Provider value={{ connected }}>{children}</SocketContext.Provider>;
}
export const useSocketStatus = () => useContext(SocketContext);
