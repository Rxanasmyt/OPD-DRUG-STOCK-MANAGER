// Admin-only notice on Home: "การสำรองข้อมูลอัตโนมัติไม่ได้รันมา > 36 ชม." — read from meta/backupStatus (stamped by the daily
// backup workflow after a verified backup). Missing stamp = say nothing (cannot tell "not deployed yet" from "broken").
import { useEffect, useState } from 'react';
import { useApp } from '../store/AppContext';
import { SystemNotice } from './SystemNotice';
import { fetchBackupStatus } from '../store/repositories/metaRepo';

export const BACKUP_STALE_MS = 36 * 60 * 60 * 1000;
const DISMISS_KEY = 'opd-backup-reminder-dismissed';

export default function BackupReminder() {
  const { state } = useApp();
  const [last, setLast] = useState<number | null>(null);
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  const isAdmin = state.authStatus === 'signedIn' && state.role === 'admin';
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    fetchBackupStatus().then((s) => { if (alive) setLast(s ? s.lastBackupAt : null); }).catch(() => { /* offline / rules: stay silent */ });
    return () => { alive = false; };
  }, [isAdmin]);
  if (!isAdmin || hidden || last == null || state.screen === 'login') return null;
  const ageH = (Date.now() - last) / 3600000;
  if (ageH * 3600000 <= BACKUP_STALE_MS) return null;
  const days = Math.floor(ageH / 24);
  return (
    <SystemNotice
      id="backup-reminder" title={'การสำรองข้อมูลอัตโนมัติไม่ได้รันมา ' + (days >= 2 ? days + ' วัน' : Math.round(ageH) + ' ชั่วโมง')}
      how="เปิด GitHub → Actions → “Firestore Backup” แล้วกดรันใหม่ (อาจถูกปิดอัตโนมัติ หรือคีย์หมดอายุ) — ระหว่างนี้ถ้าข้อมูลเสีย จะกู้ได้ถึงวันที่สำรองล่าสุดเท่านั้น"
      onHide={() => { setHidden(true); try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ } }}
    />
  );
}
