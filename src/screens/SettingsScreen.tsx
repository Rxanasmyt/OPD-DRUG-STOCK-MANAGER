import { iconText } from '../components/Glyph';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { suggestPar, defaultFloorMin, floorMinOf, parAnomalies, usageAnomalies, effectiveSubCoverDays, recommendedSubCoverDays, whLeadDaysOf, WH_ROUND_DAYS, WH_LEAD_DAYS } from '../store/selectors';
import { nf, digitsOnly, parseIntSafe, isoDate, fiscalYearStartIso, thDate, DAY } from '../utils/format';
import { notificationsSupported } from '../utils/notify';
import { StatusDot } from '../components/Badge';
import { WEEKDAY_NAME, WEEKDAY_CLINICS } from '../data/clinics';
import { REQ_CATEGORIES } from '../data/reqCategories';

// Categories the LINE stock alert can cover: the 4 requisition categories + drugs with no category set yet.
const NOTIFY_CAT_OPTIONS: { id: string; label: string }[] = [...REQ_CATEGORIES, { id: 'none', label: '❓ ยังไม่ระบุหมวด' }];

export default function SettingsScreen() {
  const {
    state, warn, applyAllSuggested, setAllMinHalfOfMax, setAllMinSuggested, recomputeUsageStats, analyzeWeekdayUsage, clearMedWeekdayPattern, clearMedPeakDay, go, updateGlobalSettings,
    setUsageDateFrom, setUsageDateTo, importUsageFile, setUsageConfirmFuzzy, clearUsageImport, commitUsageImport,
    notifyEnabled, notifyPermission, enableExpiryNotify, disableExpiryNotify,
    lowStockNotifyEnabled, enableLowStockNotify, disableLowStockNotify,
    refreshWhRequested,
  } = useApp();
  // Real-world request: editing par-auto settings / alert thresholds is Admin-only now (was
  // pharm+admin) — everyone else still sees this screen read-only (see the !canEdit branches
  // below), same treatment as before, just a narrower editor set.
  const canEdit = state.role === 'admin';
  // Bug fix (performance audit): the 9 computations below used to be plain `const`s recomputed
  // in full on every render — up to 9 separate filter/sort passes over the whole active
  // formulary (585 meds in this hospital's real seed data), re-run on every keystroke anywhere
  // in the app while this screen is mounted (e.g. a par-level input's own pre-debounce
  // optimistic patch), not just a change relevant to this screen.
  const meds = useMemo(() => state.meds.filter((m) => m.active), [state.meds]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Bug fix: these three numbers used to be pure hardcoded constants with no UI anywhere to
  // actually change them, even though this screen — labeled "ตั้งค่า" — displayed them right
  // next to real, working controls as if they were already a saved setting. Local draft state
  // + an explicit save (only enabled once the draft actually differs from the live value)
  // rather than autosave-on-every-keystroke, since these feed par calculations for the whole
  // formulary — a save should be a deliberate action, not a side effect of typing.
  const [warnDraft, setWarnDraft] = useState(String(state.expiryWarnDays));
  const [floorDraft, setFloorDraft] = useState(String(state.parFloorCoverDays));
  const [subDraft, setSubDraft] = useState(String(state.parSubCoverDays));
  const [idleDraft, setIdleDraft] = useState(String(state.idleLogoutMinutes));
  useEffect(() => setWarnDraft(String(state.expiryWarnDays)), [state.expiryWarnDays]);
  useEffect(() => setFloorDraft(String(state.parFloorCoverDays)), [state.parFloorCoverDays]);
  useEffect(() => setSubDraft(String(state.parSubCoverDays)), [state.parSubCoverDays]);
  useEffect(() => setIdleDraft(String(state.idleLogoutMinutes)), [state.idleLogoutMinutes]);
  // The measured warehouse lead time lives on the 4 requisition-round docs — load it when this screen opens (cached 10 min).
  useEffect(() => { void refreshWhRequested(); }, [refreshWhRequested]);
  // LINE stock alert categories (admin). null in state = every category; the draft always holds an explicit list.
  const allNotifyIds = NOTIFY_CAT_OPTIONS.map((o) => o.id);
  const savedNotifyIds = state.lineNotifyCategories && state.lineNotifyCategories.length ? state.lineNotifyCategories : allNotifyIds;
  const [notifyDraft, setNotifyDraft] = useState<string[]>(savedNotifyIds);
  useEffect(() => setNotifyDraft(savedNotifyIds), [state.lineNotifyCategories]); // eslint-disable-line react-hooks/exhaustive-deps
  const notifyDirty = notifyDraft.length !== savedNotifyIds.length || notifyDraft.some((x) => !savedNotifyIds.includes(x));
  const warnDirty = warnDraft !== '' && parseIntSafe(warnDraft) !== state.expiryWarnDays;
  const coverDirty = (floorDraft !== '' && parseIntSafe(floorDraft) !== state.parFloorCoverDays)
    || (subDraft !== '' && parseIntSafe(subDraft) !== state.parSubCoverDays);
  const idleDirty = idleDraft !== '' && parseIntSafe(idleDraft) !== state.idleLogoutMinutes;

  // Real-world request (follow-up): "ให้จำนวนยาที่เบิกจากคลังมีจำนวนตามความเหมาะสม...ไม่น้อยเกินไป" —
  // see GlobalSettings.effectiveLeadTimeDays' own doc comment (types.ts). Every suggestPar()/
  // parAnomalies() call below uses this instead of the raw state.parSubCoverDays, so a real,
  // currently-measured central-warehouse lead time can never be silently undersized against by a
  // possibly-stale admin-typed setting.
  const effSubCoverDays = effectiveSubCoverDays(state.parSubCoverDays, state.effectiveLeadTimeDays);

  const suggestDiff = useMemo(() => meds.filter((m) => {
    const s = suggestPar(m, state.parFloorCoverDays, effSubCoverDays);
    return !!s && (s.sub !== m.parSub || s.floor !== m.parFloor);
  }), [meds, state.parFloorCoverDays, effSubCoverDays]);
  const suggestDiffCount = suggestDiff.length;
  // Real-world request: "ทำข้อ...3 แบบดีที่สุด" (ตรวจสอบความแม่นยำของตัวเลขแนะนำ par) — suggestPar()
  // bases its whole calculation purely on the most recent 30-day window (used30), with no check
  // against how stable that number actually is. usageAnomalies() (ReportScreen's insights tab)
  // already flags a ≥40% swing vs the PRIOR 30-day window (usedPrev30) as worth a second look —
  // but "ใช้ค่าแนะนำทั้งหมด" below never cross-referenced it at all, so one click could silently
  // bake a par number sized off a data blip (a one-time bulk dispensing event, an import glitch)
  // into the live Min/Max for the whole formulary, with nobody ever having seen a warning.
  const unstableSuggestions = useMemo(() => {
    const suggestDiffIds = new Set(suggestDiff.map((m) => m.id));
    return usageAnomalies(meds).filter((a) => suggestDiffIds.has(a.med.id));
  }, [meds, suggestDiff]);
  const minHalfDiffCount = useMemo(() => meds.filter((m) => defaultFloorMin(m.parFloor) !== floorMinOf(m)).length, [meds]);
  // Real-world request: "วิเคราะห์ Min Max...ให้เหมาะกับการใช้งานหน้างานจริง" — same diff-count
  // pattern as minHalfDiffCount above, but against suggestPar()'s own data-driven Min (real usage
  // rate × half the cover-days Max represents) instead of a flat 50%-of-Max ratio.
  const minSuggestedDiffCount = useMemo(() => meds.filter((m) => {
    const s = suggestPar(m, state.parFloorCoverDays, effSubCoverDays);
    return !!s && s.min !== floorMinOf(m);
  }).length, [meds, state.parFloorCoverDays, effSubCoverDays]);

  // Real-world request: Min/Max/par substock are hand-typed numbers — an extra/missing zero,
  // or Min and Max swapped, is a genuinely easy typo to make and easy to miss just glancing at
  // a long meds list. This flags the internal-contradiction cases (always wrong, no judgment
  // call — see parAnomaliesFor()'s own doc comment) as errors, and a par that's wildly out of
  // line with the drug's own real usage rate as a softer "worth a look" review.
  const anomalies = useMemo(() => parAnomalies(meds, state.parFloorCoverDays, effSubCoverDays), [meds, state.parFloorCoverDays, effSubCoverDays]);
  const anomalyErrors = useMemo(() => anomalies.filter((a) => a.severity === 'error'), [anomalies]);
  const anomalyReviews = useMemo(() => anomalies.filter((a) => a.severity === 'review'), [anomalies]);

  // Real-world request: "นำข้อมูลการจ่ายยาหน้างานจริงในแต่ละวันจันทร์-ศุกร์ นำมาวิเคราะห์การใช้ยา
  // จริง...ยาที่ใช้ในแต่ละวันก็จะต่างกัน" — a durable insight view of every med analyzeWeekdayUsage()
  // (AppContext.tsx) found a real weekday pattern for, not just a one-time toast after running
  // it — so an admin can come back and review the list at any time, not only right after a click.
  const weekdayPatternMeds = useMemo(() => meds
    .filter((m) => m.weekdayPeakFactor && m.weekdayPeakDay)
    .sort((a, b) => (b.weekdayPeakFactor || 0) - (a.weekdayPeakFactor || 0)), [meds]);

  // Real-world request: "ยาบางตัว min max par ไม่เหมาะสม...จำนวนยาในการใช้ 1 ครั้ง เยอะกว่าค่า min
  // max ปัจจุบันอย่างมาก" (เช่น phenytoin สั่ง 3 เดือน 270 เม็ดใน 1 เคส) — same durable-insight
  // treatment as weekdayPatternMeds above, for the separate peakDayQty signal (Med's own doc
  // comment) analyzeWeekdayUsage() also now writes. Flags the ones where the real peak day
  // genuinely exceeds the med's CURRENT Max as the ones most worth a look first — those are
  // exactly the "เบิกฉุกเฉิน" risk this exists to catch, even before anyone clicks "ใช้ค่าแนะนำ".
  const peakDayMeds = useMemo(() => meds
    .filter((m) => m.peakDayQty)
    .sort((a, b) => (b.peakDayQty || 0) - (a.peakDayQty || 0)), [meds]);
  const peakDayExceedsMaxCount = useMemo(() => peakDayMeds.filter((m) => (m.peakDayQty || 0) > m.parFloor).length, [peakDayMeds]);

  const usageRows = state.usageRows || [];
  const usageMatched = usageRows.filter((r) => r.match.kind === 'exact').length;
  const usageFuzzy = usageRows.filter((r) => r.match.kind === 'fuzzy').length;
  const usageSkipped = usageRows.filter((r) => r.match.kind === 'ambiguous' || r.match.kind === 'none').length;
  const usagePeriodDays = state.usageDateFrom && state.usageDateTo
    ? Math.round((new Date(state.usageDateTo + 'T00:00:00+07:00').getTime() - new Date(state.usageDateFrom + 'T00:00:00+07:00').getTime()) / DAY) + 1
    : 0;
  const usageCanCommit = usageRows.length > 0 && usagePeriodDays > 0 && (usageFuzzy === 0 || state.usageConfirmFuzzy);

  return (
    <div className="settings-screen" style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      <div className="card" style={{ padding: 13, marginBottom: 13 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>เกณฑ์แจ้งเตือนวันหมดอายุ</div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>แจ้งเตือนเมื่อ lot เหลืออายุน้อยกว่าจำนวนวันนี้</div>
        {canEdit ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input
              value={warnDraft}
              aria-label="เกณฑ์แจ้งเตือนวันหมดอายุ (วัน)"
              onChange={(e) => setWarnDraft(digitsOnly(e.target.value))}
              inputMode="numeric"
              style={{ width: 84, border: '1px solid var(--border)', borderRadius: 10, padding: '9px 10px', fontSize: 20, fontWeight: 700, textAlign: 'center' }}
            />
            <span className="muted" style={{ fontSize: 14 }}>วัน</span>
            {warnDirty && (
              <button
                onClick={() => updateGlobalSettings({ expiryWarnDays: parseIntSafe(warnDraft, state.expiryWarnDays) })}
                className="btn-primary"
                style={{ marginLeft: 'auto', padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}
              >
                บันทึก
              </button>
            )}
          </div>
        ) : (
          <div style={{ fontSize: 24, fontWeight: 700 }}>{warn()} <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>วัน</span></div>
        )}
      </div>

      {!canEdit && (
        <div style={{ fontSize: 12, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>ดูค่าได้แต่แก้ไม่ได้ — การแก้ par level, ชั้นวาง และค่าตั้งค่าระบบสงวนไว้สำหรับ Admin เท่านั้น</div>
      )}

      {/* Real-world request: "ตอนนี้ถ้า login นานทิ้งไว้ จะไม่ logout ออกให้อัตโนมัติเลย ซึ่ง
          อันตรายสำหรับข้อมูลยา" — see the idle-tracking effect in AppContext.tsx and
          IdleLogoutWarning.tsx for the actual countdown/warning; this is just where that
          threshold gets set, same shape as เกณฑ์แจ้งเตือนวันหมดอายุ above. Shared hospital-wide
          like every other setting on this screen, not per-device. */}
      <div className="card" style={{ padding: 13, marginBottom: 13 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>ออกจากระบบอัตโนมัติเมื่อไม่มีการใช้งาน</div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>เพื่อความปลอดภัยของข้อมูลยา — จะแจ้งเตือนล่วงหน้า 1 นาทีก่อนออกจากระบบจริง</div>
        {canEdit ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input
              value={idleDraft}
              aria-label="ออกจากระบบอัตโนมัติเมื่อไม่ได้ใช้งาน (นาที)"
              onChange={(e) => setIdleDraft(digitsOnly(e.target.value))}
              inputMode="numeric"
              style={{ width: 84, border: '1px solid var(--border)', borderRadius: 10, padding: '9px 10px', fontSize: 20, fontWeight: 700, textAlign: 'center' }}
            />
            <span className="muted" style={{ fontSize: 14 }}>นาที (ต่ำสุด 5)</span>
            {idleDirty && (
              <button
                onClick={() => {
                  // updateGlobalSettings clamps to ≥5 — mirror it in the box so what you see is what was saved (typing 2 used to leave "2" + a Save button that "saved" 5).
                  const v = Math.max(5, parseIntSafe(idleDraft, state.idleLogoutMinutes));
                  setIdleDraft(String(v));
                  updateGlobalSettings({ idleLogoutMinutes: v });
                }}
                className="btn-primary"
                style={{ marginLeft: 'auto', padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}
              >
                บันทึก
              </button>
            )}
          </div>
        ) : (
          <div style={{ fontSize: 24, fontWeight: 700 }}>{state.idleLogoutMinutes} <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>นาที</span></div>
        )}
      </div>

      {/* Real-world request: "ยา HAD ไม่ต้องยืนยันสแกนก่อนครับ ตอนนี้ป้ายชั้นวางยายังไม่ได้ทำ" —
          TConfirmScreen's high-alert re-scan step needs a physical QR shelf label to scan; a
          hospital still mid-rollout of its labeling has nothing to scan yet. Shared hospital-wide
          like every other setting on this screen, not per-device — see state.requireHadScan's own
          doc comment (AppContext.tsx). Defaults to เปิดอยู่ (the safety gate stays on) until an
          admin explicitly turns it off here, and back on once labels are ready. */}
      <div className="card" style={{ padding: 13, marginBottom: 13 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>ต้องสแกน QR ยืนยันยา High Alert ก่อนเติมหน้างาน</div>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>
          ก่อนยืนยันเติมหน้างานยา High Alert (⚠ HAD) ต้องสแกน QR ฉลากที่ชั้นวางยืนยันก่อนทุกครั้ง — ปิดชั่วคราวได้ถ้ายังไม่ได้ติดป้าย QR ที่ชั้นวางยาครบ แล้วเปิดกลับมาเมื่อติดป้ายพร้อมแล้ว
        </div>
        {canEdit ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <StatusDot color={state.requireHadScan ? 'var(--green)' : 'var(--muted)'}>{state.requireHadScan ? 'เปิดอยู่' : 'ปิดอยู่'}</StatusDot>
            {/* an on/off switch instead of a "ปิด"/"เปิด" text button — the button used to name the action, not the state, which reads backwards */}
            <button
              type="button"
              role="switch"
              aria-checked={state.requireHadScan}
              aria-label="ต้องสแกน QR ยืนยันยา High Alert ก่อนเติมหน้างาน"
              className="ui-switch"
              style={{ marginLeft: 'auto' }}
              onClick={() => updateGlobalSettings({ requireHadScan: !state.requireHadScan })}
            >
              <span className="ui-switch-knob" />
            </button>
          </div>
        ) : (
          <StatusDot color={state.requireHadScan ? 'var(--green)' : 'var(--muted)'}>{state.requireHadScan ? 'เปิดอยู่' : 'ปิดอยู่'}</StatusDot>
        )}
      </div>

      {/* Real-world request: "การแจ้งเตือนสต็อกยา อยากให้เลือกเป็นหมวดหมู่ได้ เช่น ยากิน ยาฉีด" — which drug categories the scheduled LINE stock
          alert (scripts/notify-low-stock.mjs) covers. Shared hospital-wide (meta/settings.lineNotifyCategories), admin-edited; all selected = no filter. */}
      <div className="card" style={{ padding: 13, marginBottom: 13 }} data-testid="notify-categories-card">
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>หมวดยาที่แจ้งเตือนสต็อกทาง LINE</div>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>
          เลือกหมวดที่ต้องการให้ข้อความแจ้งเตือนสต็อกประจำวัน (เข้ากลุ่ม LINE) รวมไว้ — เลือกทุกหมวดเพื่อแจ้งทั้งหมด หมวดที่ไม่เลือกจะไม่ถูกนับในข้อความเลย (ทั้งยาต่ำกว่า Min/par, ยอด 0, เบิกฉุกเฉิน และใกล้หมดอายุ) ใช้ตั้งแต่รอบแจ้งเตือนถัดไป
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          {NOTIFY_CAT_OPTIONS.map((o) => {
            const on = notifyDraft.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={on}
                disabled={!canEdit}
                onClick={() => setNotifyDraft((d) => (d.includes(o.id) ? d.filter((x) => x !== o.id) : [...d, o.id]))}
                style={{ border: '1px solid ' + (on ? 'var(--green)' : 'var(--border)'), background: on ? 'var(--green-soft, var(--bg-card))' : 'var(--bg-card)', color: 'var(--ink)', padding: '9px 13px', borderRadius: 20, fontSize: 13, fontWeight: on ? 700 : 500, minHeight: 44, whiteSpace: 'nowrap' }}
              >
                {on ? '✓ ' : ''}{iconText(o.label, 17)}
              </button>
            );
          })}
        </div>
        {canEdit ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="muted" style={{ fontSize: 12 }}>{notifyDraft.length === 0 ? 'ต้องเลือกอย่างน้อย 1 หมวด' : notifyDraft.length === allNotifyIds.length ? 'แจ้งทุกหมวด' : 'แจ้งเฉพาะ ' + notifyDraft.length + ' หมวดที่เลือก'}</span>
            <button
              onClick={() => updateGlobalSettings({ lineNotifyCategories: notifyDraft.length === allNotifyIds.length ? null : notifyDraft })}
              disabled={!notifyDirty || notifyDraft.length === 0}
              style={{ marginLeft: 'auto', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44, opacity: !notifyDirty || notifyDraft.length === 0 ? 0.5 : 1 }}
            >
              บันทึก
            </button>
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 12 }}>แก้ไขได้เฉพาะแอดมิน</div>
        )}
      </div>

      {/* Per-device opt-in, not a par setting — visible/settable to every role since it's just
          "แจ้งฉันตอนเปิดแอพ" on whatever phone/tablet this is, not something that affects anyone
          else's view. See utils/notify.ts for why this can only ever fire while the app is
          actually opened — a real background push needs a server this static site doesn't have. */}
      <div className="card" style={{ padding: 13, marginBottom: 13 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>แจ้งเตือนยาใกล้หมดอายุ</div>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>
          แจ้งเตือนระดับเครื่อง (OS notification) ตอนเปิดแอพ ถ้ามียาใกล้หมดอายุหรือหมดอายุแล้ว — สูงสุดวันละ 1 ครั้ง ใช้เกณฑ์วันเดียวกับ "เกณฑ์แจ้งเตือนวันหมดอายุ" ด้านบน ต้องเปิดแอพจริงถึงจะแจ้งได้ (ไม่ใช่ push เบื้องหลังแบบแอพมือถือทั่วไป เพราะระบบนี้ไม่มีเซิร์ฟเวอร์คอยเช็คให้)
        </div>
        {!notificationsSupported() ? (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>เบราว์เซอร์/อุปกรณ์นี้ไม่รองรับการแจ้งเตือนแบบนี้</div>
        ) : notifyEnabled ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <StatusDot color="var(--green)">เปิดอยู่</StatusDot>
            <button onClick={disableExpiryNotify} style={{ marginLeft: 'auto', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}>ปิด</button>
          </div>
        ) : notifyPermission === 'denied' ? (
          <div style={{ fontSize: 12, color: 'var(--red)' }}>เบราว์เซอร์บล็อกการแจ้งเตือนไว้ — ไปเปิดสิทธิ์แจ้งเตือนให้เว็บนี้ในตั้งค่าเบราว์เซอร์/ระบบก่อน แล้วลองใหม่</div>
        ) : (
          <button onClick={enableExpiryNotify} className="btn-primary" style={{ padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40 }}>เปิดแจ้งเตือน</button>
        )}
      </div>

      {/* Same shape/reasoning as ยาใกล้หมดอายุ above — independent topic/opt-in so someone can
          turn this on without the expiry one or vice versa (see utils/notify.ts). Uses "Min"
          per drug (floorMinOf — see หน้าจัดการรายการยา to set it per item) and the same
          isUrgentLow() split TransferScreen's "เร่งด่วนวันนี้" filter uses, so the notification
          body always agrees with what that screen would actually show if opened right now. */}
      <div className="card" style={{ padding: 13, marginBottom: 13 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>แจ้งเตือนยาต่ำกว่า Min (ควรเติมหน้างาน)</div>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>
          แจ้งเตือนระดับเครื่อง (OS notification) ตอนเปิดแอพ ถ้ามียาถึงจุดต้องเติม (Min) แล้ว — สูงสุดวันละ 1 ครั้ง เกณฑ์ "Min" ตั้งได้แยกทีละยาที่หน้าจัดการรายการยา (ยาที่ใช้บ่อยตั้ง Min สูงขึ้นจะเติมบ่อย/ครั้งละน้อย ยาที่ใช้นาน ๆ ครั้งตั้ง Min ต่ำจะเติมนาน ๆ ครั้ง) ต้องเปิดแอพจริงถึงจะแจ้งได้เหมือนแจ้งเตือนวันหมดอายุด้านบน
        </div>
        {!notificationsSupported() ? (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>เบราว์เซอร์/อุปกรณ์นี้ไม่รองรับการแจ้งเตือนแบบนี้</div>
        ) : lowStockNotifyEnabled ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <StatusDot color="var(--green)">เปิดอยู่</StatusDot>
            <button onClick={disableLowStockNotify} style={{ marginLeft: 'auto', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}>ปิด</button>
          </div>
        ) : notifyPermission === 'denied' ? (
          <div style={{ fontSize: 12, color: 'var(--red)' }}>เบราว์เซอร์บล็อกการแจ้งเตือนไว้ — ไปเปิดสิทธิ์แจ้งเตือนให้เว็บนี้ในตั้งค่าเบราว์เซอร์/ระบบก่อน แล้วลองใหม่</div>
        ) : (
          <button onClick={enableLowStockNotify} className="btn-primary" style={{ padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40 }}>เปิดแจ้งเตือน</button>
        )}
      </div>

      <div style={{ background: 'var(--green-tint)', borderRadius: 12, padding: '12px 13px', marginBottom: 13 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>par อัตโนมัติจากสถิติการใช้</div>
        {/* keep in step with selectors.ts parBreakdown() — every rule that can set a number is listed here */}
        <details className="par-rules">
          <summary>{iconText('ℹ วิธีคำนวณ Min / Max / par (แตะเพื่ออ่าน)')}</summary>
        <div data-testid="par-auto-rules" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 9 }}>
          <div>คำนวณจากยอดจ่ายจริงใน HOSxP ของแต่ละรายการ แล้ว<b>เลือกค่าที่สูงที่สุด</b>จากหลายเกณฑ์:</div>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            <li><b>อัตราใช้/วัน</b> = ค่าที่สูงกว่าระหว่างอัตราเฉลี่ย 30 วัน (ถ่วงกับเดือนก่อน) และอัตรา 10 วันทำการล่าสุด</li>
            <li><b>Max หน้างาน</b> ไม่ต่ำกว่า: อัตราใช้ × วันสำรองหน้างาน × ตัวคูณผันผวน (ไม่เกิน ×1.5) · ยอดใช้จริงช่วงที่หนักที่สุดเท่าจำนวนวันนั้น (P95, ~8 สัปดาห์) · ยอดใช้ต่อวันที่เปอร์เซ็นไทล์ 90 × จำนวนวัน (ไม่เกิน 1.25 เท่าของยอดจริงช่วงที่หนักที่สุด) · วันที่จ่ายสูงสุด</li>
            <li><b>Min หน้างาน</b> ไม่ต่ำกว่า: ยอดใช้จริง 2 วันที่หนักที่สุด (ไม่เกิน 70% ของ Max) และ P90 × 2 วัน — ต่ำกว่า Max เสมอ</li>
            <li><b>par substock</b> = อัตราใช้ × วันสำรอง substock × ตัวคูณผันผวนที่ลดตามความยาวรอบ ไม่ต่ำกว่า Max หน้างาน และไม่ต่ำกว่ายอดใช้จริงทั้งรอบที่หนักที่สุด (P95 จากประวัติ ~8 สัปดาห์ — เมื่อมีประวัติครบ ~3 เดือนจะใช้ช่วง ~6 เดือน)</li>
            <li>ยา High Alert เผื่อที่ชั้นเพิ่ม ×1.5 · ยาที่ชั้นหมดบ่อย (≥ 3 วันใน 30 วัน) เผื่อเพิ่ม ×1.3 · ปัดเป็นกล่องเต็มเมื่อกล่องเล็ก</li>
            <li>ยาที่<b>ไม่มี substock</b>: Max หน้างานใช้จำนวนวันสำรอง substock (ชั้นต้องอยู่ได้จนของจากคลังใหญ่มา) และไม่ใช้เกณฑ์ P90</li>
          </ul>
          <div className="muted" style={{ marginTop: 4 }}>ดูว่าแต่ละตัวยาได้เลขจากเกณฑ์ไหนที่ “🔍 ทำไมได้เลขนี้” ในหน้าแก้ไขยา</div>
        </div>
        </details>
        {/* "par substock สำรอง" ควรครอบคลุมรอบเบิกจากคลังใหญ่จริง (สัปดาห์ที่ 1/3 ของเดือน — ห่างกัน
            สูงสุด ~2-3 สัปดาห์แล้วแต่ปฏิทิน) บวกเผื่อดีเลย์จากบริษัทยาไม่มาส่ง (พบได้จริงถึง ~1
            สัปดาห์) — ไม่งั้นวันที่ของมาช้า substock อาจหมดพอดีโดยไม่มีกันชนเหลือเลย ปกติแนะนำ ~28
            วัน (รอบเบิกที่ยาวสุด + เผื่อดีเลย์ 1 สัปดาห์) */}
        <div style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 4, color: 'var(--muted)' }}>{iconText('💡 par substock สำรอง ควรตั้งให้ครอบคลุม 1 รอบเบิกจากคลังใหญ่ (')}{WH_ROUND_DAYS} วัน) + เวลาที่ของมาส่ง (~{WH_LEAD_DAYS} วัน) = ~{WH_ROUND_DAYS + WH_LEAD_DAYS} วัน — ตั้งเพิ่มอีกราว 1 สัปดาห์ (~{WH_ROUND_DAYS + WH_LEAD_DAYS + 7} วัน) ถ้าอยากเผื่อบริษัทยาส่งช้า (ถ้ามีข้อมูลรับของจริง กล่อง ⏱ ด้านล่างจะบอกตัวเลขที่วัดได้)</div>
        {state.whLeadStats && (() => {
          const rec = recommendedSubCoverDays(WH_ROUND_DAYS, state.whLeadStats);
          const short = rec > state.parSubCoverDays;
          return (
            <div data-testid="lead-time-advice" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 6, background: short ? 'var(--amber-bg)' : 'var(--bg-subtle)', color: short ? 'var(--amber-ink)' : 'var(--muted)', borderRadius: 10, padding: '9px 11px' }}>
              ⏱ <b>ของจากคลังมาส่งจริง</b> (วัดจากพิมพ์ใบขอ → รับของครั้งแรก {state.whLeadStats.n} รอบล่าสุด): เฉลี่ย {state.whLeadStats.avg} วัน · ช้าสุด {state.whLeadStats.max} วัน (p90 = {state.whLeadStats.p90}).
              {' '}รอบเบิก {WH_ROUND_DAYS} วัน + ของมาช้า {whLeadDaysOf(state.whLeadStats)} วัน → <b>ควรตั้ง par substock สำรอง ≥ {rec} วัน</b>
              {short ? ' (ตอนนี้ตั้ง ' + state.parSubCoverDays + ' — ถ้าของมาช้าแบบนี้ ยาที่ใช้สม่ำเสมอเสี่ยงหมดก่อนของมา)' : ' (ตอนนี้ตั้ง ' + state.parSubCoverDays + ' — เพียงพอ ✓)'}
            </div>
          );
        })()}
        {/* Real-world request (follow-up): "ให้จำนวนยาที่เบิกจากคลังมีจำนวนตามความเหมาะสม...ไม่น้อย
            เกินไป" — see GlobalSettings.effectiveLeadTimeDays' own doc comment (types.ts). Shown
            only when it would actually matter (real lead time exceeds the typed setting), so an
            admin understands WHY the suggested par might be larger than parSubCoverDays alone
            would predict, instead of it silently happening with no visible trace anywhere. */}
        {state.effectiveLeadTimeDays != null && state.effectiveLeadTimeDays > state.parSubCoverDays && (
          <div style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 4, background: 'var(--amber-bg)', color: 'var(--amber-ink)', borderRadius: 10, padding: '9px 11px' }}>
            ⚠️ เวลารอรับยาจากคลังใหญ่จริง (จากข้อมูล receiveLeadTime) เฉลี่ย ~{state.effectiveLeadTimeDays} วัน — นานกว่าค่า par substock สำรองที่ตั้งไว้ ({state.parSubCoverDays} วัน) ระบบจะใช้ {state.effectiveLeadTimeDays} วันในการคำนวณค่าแนะนำ par จริง เพื่อไม่ให้ประเมินต่ำกว่าความเป็นจริง — ปรับค่าด้านล่างขึ้นถ้าต้องการให้ตรงกัน
          </div>
        )}
        {/* par หน้างานสำรอง ต้องครอบคลุมช่วงวันศุกร์-จันทร์ (เติมหน้างานทุกวันทำการ แต่ไม่เติม
            เสาร์-อาทิตย์) ที่เติมวันศุกร์ต้องอยู่ได้ถึงวันจันทร์ = ช่องว่างจริง 3 วัน + เผื่ออีก 1 วัน
            สำหรับความผันผวน/กำลังคนน้อยที่บางวันอาจเติมไม่ครบทุกตัว */}
        <div style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 9, color: 'var(--muted)' }}>{iconText('💡 par หน้างานสำรอง ต้องครอบคลุมช่วงศุกร์–จันทร์ (เติมหน้างานทุกวันทำการ แต่ไม่เติมเสาร์-อาทิตย์ — ของที่เติมวันศุกร์ต้องอยู่ได้ถึงเช้าวันจันทร์ ช่องว่างจริง 3 วัน) บวกเผื่ออีก 1 วันสำหรับกำลังคนน้อย — แนะนำ ~4 วัน')}</div>
        {canEdit && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginBottom: 10, flexWrap: 'wrap' }}>
            <label>
              <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>par หน้างานสำรอง (วัน)</span>
              <input
                value={floorDraft}
                onChange={(e) => setFloorDraft(digitsOnly(e.target.value))}
                inputMode="numeric"
                style={{ width: 70, border: '1px solid var(--border)', borderRadius: 9, padding: '8px 9px', fontSize: 16, fontWeight: 600, textAlign: 'center' }}
              />
            </label>
            <label>
              <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>par substock สำรอง (วัน)</span>
              <input
                value={subDraft}
                onChange={(e) => setSubDraft(digitsOnly(e.target.value))}
                inputMode="numeric"
                style={{ width: 70, border: '1px solid var(--border)', borderRadius: 9, padding: '8px 9px', fontSize: 16, fontWeight: 600, textAlign: 'center' }}
              />
            </label>
            {coverDirty && (
              <button
                onClick={() => {
                  // same mirror of updateGlobalSettings' ≥1 clamp (0 days would size every par to 1 unit)
                  const f = Math.max(1, parseIntSafe(floorDraft, state.parFloorCoverDays));
                  const sb = Math.max(1, parseIntSafe(subDraft, state.parSubCoverDays));
                  setFloorDraft(String(f)); setSubDraft(String(sb));
                  updateGlobalSettings({ parFloorCoverDays: f, parSubCoverDays: sb });
                }}
                className="btn-primary"
                style={{ padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}
              >
                บันทึก
              </button>
            )}
          </div>
        )}
        {!canEdit && (
          <div style={{ fontSize: 12.5, marginBottom: 9 }}>par หน้างานสำรอง {state.parFloorCoverDays} วัน, par substock สำรอง {state.parSubCoverDays} วัน</div>
        )}
        {canEdit && unstableSuggestions.length > 0 && (
          <div style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 10, background: 'var(--amber-bg)', color: 'var(--amber-ink)', borderRadius: 10, padding: '9px 11px' }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              ⚠ {unstableSuggestions.length} จาก {suggestDiffCount} รายการที่จะเปลี่ยน มีอัตราการใช้ผันผวนมาก (เปลี่ยน ≥40% จากช่วง 30 วันก่อนหน้า)
            </div>
            <div style={{ marginBottom: unstableSuggestions.length > 0 ? 6 : 0 }}>
              ค่าแนะนำของรายการเหล่านี้อิงจากแค่ 30 วันล่าสุด — ถ้าช่วงนั้นมีเหตุการณ์ผิดปกติ (จ่ายยาครั้งใหญ่ครั้งเดียว, นำเข้าข้อมูลผิดช่วง) ค่าที่แนะนำอาจสูง/ต่ำเกินจริง ควรตรวจสอบรายตัวก่อนกด "ใช้ค่าแนะนำทั้งหมด" ด้านล่าง
            </div>
            <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {unstableSuggestions.slice(0, 8).map((a) => (
                <div key={a.med.id} style={{ fontSize: 11, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ overflowWrap: 'anywhere', lineHeight: 1.35 }}>{a.med.name}</span>
                  <span style={{ flex: 'none', fontWeight: 600 }}>{nf(a.med.usedPrev30)} → {nf(a.med.used30)} ({a.direction === 'up' ? '+' : ''}{Math.round(a.changePct * 100)}%)</span>
                </div>
              ))}
              {unstableSuggestions.length > 8 && <div className="muted">และอีก {unstableSuggestions.length - 8} รายการ</div>}
            </div>
          </div>
        )}
        {canEdit && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={applyAllSuggested} disabled={!!state.busy['applyAllSuggested']} className="btn-primary" style={{ padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40, opacity: state.busy['applyAllSuggested'] ? 0.7 : 1 }}>
              {state.busy['applyAllSuggested'] ? 'กำลังบันทึก…' : `ใช้ค่าแนะนำทั้งหมด (${suggestDiffCount} รายการเปลี่ยน)`}
            </button>
            <button onClick={recomputeUsageStats} disabled={!!state.busy['recomputeUsageStats']} style={{ border: '1px solid var(--green)', background: 'var(--bg-card)', color: 'var(--green)', padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40, opacity: state.busy['recomputeUsageStats'] ? 0.7 : 1 }}>
              {state.busy['recomputeUsageStats'] ? 'กำลังคำนวณ…' : 'คำนวณสถิติการใช้ใหม่จากประวัติ HOSxP ↺'}
            </button>
            <button
              onClick={analyzeWeekdayUsage}
              disabled={!!state.busy['analyzeWeekdayUsage']}
              title="วิเคราะห์รูปแบบการใช้ยารายวันจันทร์-ศุกร์ (91 วันล่าสุด) และวันจ่ายยาสูงสุดในวันเดียว (180 วันล่าสุด) จากประวัติ HOSxP — ยาที่มีวันใช้มากผิดปกติชัดเจน (เช่น ตรงกับวันคลินิกเฉพาะทาง หรือมีเคสสั่งยาคราวละมากๆ) จะได้ par หน้างาน/substock ที่สูงพอรองรับวันนั้นโดยเฉพาะ — ระบบวิเคราะห์ให้อัตโนมัติทุกวันแล้ว ไม่ต้องกดเองก็ได้ ปุ่มนี้มีไว้สำหรับสั่งวิเคราะห์ทันทีหลังนำเข้าข้อมูล HOSxP ย้อนหลังจำนวนมาก"
              style={{ border: '1px solid var(--ipd)', background: 'var(--bg-card)', color: 'var(--ipd)', padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40, opacity: state.busy['analyzeWeekdayUsage'] ? 0.7 : 1 }}
            >
              {state.busy['analyzeWeekdayUsage'] ? 'กำลังวิเคราะห์…' : 'วิเคราะห์รูปแบบการใช้ยารายวัน/วันจ่ายสูงสุด ↺'}
            </button>
            {minSuggestedDiffCount > 0 && (
              <button
                onClick={setAllMinSuggested}
                disabled={!!state.busy['setAllMinSuggested']}
                title="เขียนทับค่า Min ของยาทุกตัวที่มีสถิติการใช้ (รวมที่เคยตั้งเองไว้) ด้วยค่าที่คำนวณจากอัตราการใช้จริงของยาตัวนั้นๆ"
                style={{ border: '1px solid var(--green)', background: 'var(--green-tint)', color: 'var(--green)', padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40, opacity: state.busy['setAllMinSuggested'] ? 0.7 : 1 }}
              >
                {state.busy['setAllMinSuggested'] ? 'กำลังบันทึก…' : `ตั้ง Min ตามอัตราการใช้จริงทั้งหมด (${minSuggestedDiffCount} รายการเปลี่ยน)`}
              </button>
            )}
            {minHalfDiffCount > 0 && (
              <button
                onClick={setAllMinHalfOfMax}
                disabled={!!state.busy['setAllMinHalfOfMax']}
                title="เขียนทับค่า Min ของยาทุกตัว (รวมที่เคยตั้งเองไว้) ให้เป็น 50% ของ Max — สำหรับยาที่ยังไม่มีสถิติการใช้พอให้คำนวณตามจริง"
                style={{ border: '1px solid var(--amber)', background: 'var(--amber-bg)', color: 'var(--amber-ink)', padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40, opacity: state.busy['setAllMinHalfOfMax'] ? 0.7 : 1 }}
              >
                {state.busy['setAllMinHalfOfMax'] ? 'กำลังบันทึก…' : `ตั้ง Min ที่เหลือ = 50% ของ Max (${minHalfDiffCount} รายการเปลี่ยน)`}
              </button>
            )}
          </div>
        )}
        {/* Real-world request: "used30 ไม่มีการคำนวณใหม่อัตโนมัติ...ไม่มีสัญญาณเตือนว่าข้อมูลเก่า
            แค่ไหนแล้ว" — scripts/recompute-usage-stats.mjs now runs this same calculation
            automatically every day (see its own header comment), but staff still need to actually
            SEE that it's current — or notice if the scheduled job ever silently stops running
            (a missing/expired secret, a billing issue) — not just trust it blindly.
            Real-world request (this round): "อยากให้รันอัตโนมัติ โดยไม่ต้องพึ่งคนกด เนื่องจากบางที
            ลืมกดทำให้ min max par ไม่ปรับตามการใช้ยาจริง" — scripts/recompute-usage-stats.mjs now
            also runs the weekday-pattern/peak-day analysis (below) in the SAME daily job, writing
            the SAME usageStatsRecomputedAt timestamp — this one indicator now honestly covers
            every input suggestPar() reads, not just used30/usedPrev30. */}
        {(() => {
          const at = state.usageStatsRecomputedAt;
          const daysAgo = at ? Math.floor((Date.now() - at) / DAY) : null;
          // The scheduled job runs daily — 2 days of silence already means it skipped at least
          // one run; anything past that is worth flagging in amber/red rather than staying quiet.
          const stale = daysAgo === null || daysAgo >= 2;
          const veryStale = daysAgo === null || daysAgo >= 7;
          return (
            <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 8, color: veryStale ? 'var(--red)' : stale ? 'var(--amber-ink)' : undefined, fontWeight: stale ? 600 : undefined }}>
              {at
                ? 'คำนวณสถิติการใช้ยาล่าสุด (รวมรูปแบบรายวัน/วันจ่ายสูงสุด): ' + thDate(at) + (daysAgo === 0 ? ' (วันนี้)' : ' (' + nf(daysAgo || 0) + ' วันที่แล้ว)') + (stale ? ' — นานกว่าปกติ ตรวจสอบระบบอัตโนมัติ (recompute-usage-stats.yml) หรือกด "คำนวณสถิติการใช้ใหม่" เองด้านบน' : ' — ระบบคำนวณให้อัตโนมัติทุกวันแล้ว ไม่ต้องกดเอง')
                : 'ยังไม่เคยคำนวณสถิติการใช้ยาเลย — กด "คำนวณสถิติการใช้ใหม่จากประวัติ HOSxP" ด้านบนอย่างน้อย 1 ครั้ง ค่าแนะนำ par ทั้งหมดจะยังไม่แม่นยำจนกว่าจะทำขั้นตอนนี้'}
              {' '}อัตราการใช้คำนวณจากประวัติ "นำเข้าจาก HOSxP" เท่านั้น ถ้ากดตอนที่ยังไม่มีประวัติ HOSxP เลย ค่าจะกลายเป็น 0 ทั้งหมด
            </div>
          );
        })()}
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 4 }}>"วิเคราะห์รูปแบบการใช้ยารายวัน" ตรวจแยกแต่ละวันจันทร์-ศุกร์จากประวัติ HOSxP 91 วันล่าสุด (ต้องมีข้อมูลอย่างน้อย 4 ครั้งต่อวันถึงจะนับ) — ยาที่พบวันใช้มากผิดปกติชัดเจนจะได้ par หน้างานที่แนะนำสูงขึ้นเฉพาะให้พอรองรับวันนั้น โดยไม่กระทบ par substock (รอบเบิกคลังใหญ่ยาวพอที่จะเกลี่ยยอดในแต่ละวันออกไปเองอยู่แล้ว) — พร้อมกันนี้จะตรวจหาวันที่จ่ายยาสูงสุดในวันเดียวจากประวัติ 180 วันล่าสุดด้วย (เช่น เคสสั่งยา 3 เดือนครั้งเดียว) แล้วทำให้ par หน้างาน/substock ไม่ต่ำกว่าวันที่จ่ายสูงสุดนั้น ป้องกันไม่ให้ต้องเบิกฉุกเฉินซ้ำเมื่อเคสแบบเดียวกันเกิดขึ้นอีก — ตอนนี้ระบบรันวิเคราะห์นี้ให้อัตโนมัติทุกวันแล้วเช่นกัน ปุ่มด้านบนมีไว้สำหรับสั่งวิเคราะห์ทันทีเท่านั้น</div>
      </div>

      {weekdayPatternMeds.length > 0 && (
        <div className="card" style={{ padding: 13, marginBottom: 13, border: '1px solid var(--ipd)', background: 'var(--ipd-bg)' }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4, color: 'var(--ipd)' }}>
            📅 ยาที่มีรูปแบบการใช้รายวันชัดเจน ({weekdayPatternMeds.length} รายการ)
          </div>
          <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 10 }}>
            จากการวิเคราะห์ประวัติ HOSxP ล่าสุด — par หน้างานที่แนะนำของรายการเหล่านี้คิดรวมวันที่ใช้มากที่สุดของแต่ละตัวไว้แล้ว (ไม่ใช่แค่ค่าเฉลี่ยทั้งสัปดาห์)
          </div>
          <div className="stagger" style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
            {weekdayPatternMeds.slice(0, 30).map((m) => {
              // Follow-up request: a drug genuinely busy on a SECOND weekday (not just its single
              // busiest one) used to be invisible here — weekdayPattern (all 5 ratios) lets this
              // list every weekday that's also meaningfully elevated, same 1.15 threshold
              // analyzeWeekdayUsage() itself uses, excluding the peak day already shown above it.
              const secondaryDays = (m.weekdayPattern || [])
                .map((ratio, i) => ({ wd: i + 1, ratio }))
                .filter((d) => d.wd !== m.weekdayPeakDay && d.ratio >= 1.15)
                .sort((a, b) => b.ratio - a.ratio);
              return (
                <div key={m.id} style={{ background: 'var(--bg-card)', borderRadius: 9, padding: '8px 10px', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.35, flex: 1 }}>{m.name}</span>
                    <span style={{ flex: 'none', fontSize: 11, fontWeight: 700, color: 'var(--ipd)' }}>×{m.weekdayPeakFactor?.toFixed(2)}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
                    ใช้มากสุดวัน{WEEKDAY_NAME[m.weekdayPeakDay as number]}
                    {WEEKDAY_CLINICS[m.weekdayPeakDay as number] ? ' — ตรงกับคลินิก: ' + WEEKDAY_CLINICS[m.weekdayPeakDay as number] : ''}
                    {/* Follow-up request: show how much real history backs this number, so an
                        admin can judge a borderline case (right at the minimum) differently from
                        a well-established one, instead of taking the bare multiplier on faith. */}
                    {' · จากข้อมูล ' + nf(m.weekdayPeakOccurrences || 0) + ' ครั้ง'}
                  </div>
                  {secondaryDays.length > 0 && (
                    <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
                      ใช้มากกว่าปกติอีกด้วย: {secondaryDays.map((d) => WEEKDAY_NAME[d.wd] + ' ×' + d.ratio.toFixed(2)).join(', ')}
                    </div>
                  )}
                  {/* Follow-up request: "แก้ไข/ยกเลิกรูปแบบที่ตรวจพบเองไม่ได้" — previously the only
                      way to clear a wrongly-detected pattern was to wait for new data to flatten
                      it out on a later analyzeWeekdayUsage() run. */}
                  {/* Bug fix (audit finding — tap-target sweep): no minHeight at all (just
                      '2px 0' padding around 10.5px text) — well under the ≥44px convention. */}
                  <button
                    onClick={() => clearMedWeekdayPattern(m.id)}
                    style={{ marginTop: 5, border: 0, background: 'transparent', color: 'var(--muted)', fontSize: 11, fontWeight: 600, padding: '2px 0', minHeight: 44, minWidth: 44 }}
                  >
                    ✕ ล้างรูปแบบนี้
                  </button>
                </div>
              );
            })}
            {weekdayPatternMeds.length > 30 && <div className="muted" style={{ fontSize: 11 }}>และอีก {weekdayPatternMeds.length - 30} รายการ</div>}
          </div>
        </div>
      )}

      {/* Real-world request: "ยาบางตัว min max par ไม่เหมาะสม...จำนวนยาในการใช้ 1 ครั้ง เยอะกว่า
          ค่า min max ปัจจุบันอย่างมาก" (เช่น phenytoin สั่ง 3 เดือน 270 เม็ดใน 1 เคส ยาก็ต้องเบิก
          ฉุกเฉินหน้างานจริง) — same durable-insight-card treatment as weekdayPatternMeds above,
          red/amber (not the neutral ipd-blue the weekday card uses) specifically because a drug
          whose peak already exceeds its current Max is an active, unresolved risk right now —
          not just an interesting pattern to know about. */}
      {peakDayMeds.length > 0 && (
        <div className="card" style={{ padding: 13, marginBottom: 13, border: '1px solid ' + (peakDayExceedsMaxCount > 0 ? 'var(--red)' : 'var(--amber)'), background: peakDayExceedsMaxCount > 0 ? 'var(--red-bg, #fbeceb)' : 'var(--amber-bg)' }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4, color: peakDayExceedsMaxCount > 0 ? 'var(--red)' : 'var(--amber-ink)' }}>
            🚨 ยาที่มีวันจ่ายยาสูงสุดในวันเดียวสูงผิดปกติ ({peakDayMeds.length} รายการ{peakDayExceedsMaxCount > 0 ? `, ${peakDayExceedsMaxCount} รายการเกิน Max ปัจจุบัน` : ''})
          </div>
          <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 10 }}>
            จากการวิเคราะห์ประวัติ HOSxP 180 วันล่าสุด — "จ่ายสูงสุด 1 วัน" ด้านล่างคือวันที่มีการจ่ายยาตัวนี้มากที่สุดในวันเดียว (เช่น เคสสั่งยาคราวละมากๆ) นับตามรอบเติมชั้นยา — วันศุกร์รวมยอดเสาร์-อาทิตย์ที่ต่อท้ายเข้าไปด้วย เพราะชั้นยาเติมเฉพาะวันทำการ แสดงไว้เพื่อให้ทราบ แต่ค่าแนะนำ Max (par) ไม่ได้ใช้ตัวเลขนี้ตรงๆอีกต่อไป — ใช้ "เปอร์เซ็นไทล์ 90" แทน (ตัวเลขที่สูงแต่ยังเกิดขึ้นจริงบ่อยพอจะนับเป็นรูปแบบ ไม่ใช่วันผิดปกติเพียงวันเดียว) เพื่อไม่ให้วันจ่ายสูงผิดปกติเพียงวันเดียวดึง Max ขึ้นสูงเกินจริง ถ้าเภสัชกรเห็นว่าความเสี่ยงแบบนี้จะเกิดขึ้นอีก ควรปรับ Max เองเพิ่มเติม
          </div>
          <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
            {peakDayMeds.slice(0, 30).map((m) => {
              const exceedsMax = (m.peakDayQty || 0) > m.parFloor;
              return (
                <div key={m.id} style={{ background: 'var(--bg-card)', borderRadius: 9, padding: '8px 10px', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.35, flex: 1 }}>{m.name}</span>
                    <span style={{ flex: 'none', fontSize: 11, fontWeight: 700, color: exceedsMax ? 'var(--red)' : 'var(--amber-ink)' }}>จ่ายสูงสุด 1 วัน {nf(m.peakDayQty || 0)} {m.unit}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
                    จ่ายสูงสุดวันที่ {m.peakDayDate ? thDate(new Date(m.peakDayDate + 'T00:00:00+07:00').getTime()) : '-'}
                    {m.peakDayP90Qty != null && <> · ใช้คำนวณ Max จริง (เปอร์เซ็นไทล์ 90): {nf(m.peakDayP90Qty)} {m.unit}</>}
                    {exceedsMax && <span style={{ color: 'var(--red)', fontWeight: 600 }}> — จ่ายสูงสุด 1 วันนี้เกิน Max ปัจจุบัน ({nf(m.parFloor)} {m.unit})</span>}
                  </div>
                  {/* Same immediate-clear escape hatch as the weekday-pattern card's "✕ ล้าง
                      รูปแบบนี้" — a genuinely one-time event (data-entry error, a med being
                      discontinued) shouldn't have to wait PEAK_LOOKBACK_DAYS for new history to
                      age the old peak out on its own. */}
                  {/* Bug fix (audit finding — tap-target sweep): same gap as "✕ ล้างรูปแบบนี้" above. */}
                  <button
                    onClick={() => clearMedPeakDay(m.id)}
                    style={{ marginTop: 5, border: 0, background: 'transparent', color: 'var(--muted)', fontSize: 11, fontWeight: 600, padding: '2px 0', minHeight: 44, minWidth: 44 }}
                  >
                    ✕ ล้างค่านี้
                  </button>
                </div>
              );
            })}
            {peakDayMeds.length > 30 && <div className="muted" style={{ fontSize: 11 }}>และอีก {peakDayMeds.length - 30} รายการ</div>}
          </div>
        </div>
      )}

      {anomalies.length > 0 && (
        <div className="card" style={{ padding: 13, marginBottom: 13, border: '1px solid ' + (anomalyErrors.length > 0 ? 'var(--red)' : 'var(--amber)'), background: anomalyErrors.length > 0 ? 'var(--red-bg, #fbeceb)' : 'var(--amber-bg)' }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4, color: anomalyErrors.length > 0 ? 'var(--red)' : 'var(--amber-ink)' }}>
            ⚠️ par Min/Max/substock ที่ดูผิดปกติ ({anomalies.length} รายการ)
          </div>
          <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 10 }}>
            {anomalyErrors.length > 0 && <>{anomalyErrors.length} รายการขัดแย้งในตัวเอง (เช่น Min ≥ Max, ยังไม่ได้ตั้ง par ทั้งที่มีการจ่ายจริง) ควรแก้ไข{anomalyReviews.length > 0 ? ' · ' : ''}</>}
            {anomalyReviews.length > 0 && <>{anomalyReviews.length} รายการค่าต่างจากที่แนะนำจากสถิติการใช้จริงมาก ควรตรวจสอบ</>}
          </div>
          <div tabIndex={0} role="group" aria-label="รายการยา (เลื่อนดูได้)" style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
            {anomalies.slice(0, 30).map((a, i) => (
              <div key={a.med.id + a.code + i} style={{ background: 'var(--bg-card)', borderRadius: 9, padding: '8px 10px', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: a.severity === 'error' ? 'var(--red)' : 'var(--amber-ink)' }}>
                    {a.severity === 'error' ? 'ผิดพลาด' : 'ควรทบทวน'}
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.35 }}>{a.med.name}</span>
                </div>
                <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>{a.note}</div>
              </div>
            ))}
            {anomalies.length > 30 && <div className="muted" style={{ fontSize: 11, textAlign: 'center' }}>และอีก {anomalies.length - 30} รายการ</div>}
          </div>
          {canEdit && (
            <button onClick={() => go('meds')} style={{ marginTop: 10, width: '100%', border: 0, background: anomalyErrors.length > 0 ? 'var(--red)' : 'var(--amber)', color: 'var(--ink-soft)', padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40 }}>
              ไปที่จัดการรายการยา เพื่อแก้ไข →
            </button>
          )}
        </div>
      )}

      {canEdit && (
        <div className="card" style={{ padding: 13, marginBottom: 13 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>นำเข้าอัตราการใช้จากไฟล์</div>
          <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>
            สำหรับยาที่ยังไม่มีประวัติ "นำเข้าจาก HOSxP" ในแอปพอ (60 วัน) — แนบไฟล์รายงานการใช้ยาจาก HOSxP (.xls/.xlsx) หรือ CSV รูปแบบ "ชื่อยา,จำนวนที่ใช้" ตามช่วงวันที่ที่ห้องยามีข้อมูลจริง (เช่น ปีงบประมาณปัจจุบันที่ยังไม่ครบปี) ระบบจะคำนวณอัตราเฉลี่ย/วันจากจำนวนวันในช่วงนั้นให้เอง — ปรับแค่ตัวเลขอัตราการใช้ที่ใช้แนะนำ par เท่านั้น ไม่กระทบยอดคงคลังจริง
          </div>

          <div className="grid-2" style={{ marginBottom: 8 }}>
            <label>
              <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>จากวันที่</span>
              <input type="date" value={state.usageDateFrom} onChange={(e) => setUsageDateFrom(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 16, minHeight: 40 }} />
            </label>
            <label>
              <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>ถึงวันที่</span>
              <input type="date" value={state.usageDateTo} onChange={(e) => setUsageDateTo(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 16, minHeight: 40 }} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            <button onClick={() => { setUsageDateFrom(fiscalYearStartIso()); setUsageDateTo(isoDate(Date.now())); }} className="chip" style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)' }}>ปีงบประมาณนี้ (ต.ค.–ปัจจุบัน)</button>
            <button onClick={() => { const to = Date.now(); setUsageDateTo(isoDate(to)); setUsageDateFrom(isoDate(to - 30 * DAY)); }} className="chip" style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)' }}>30 วันล่าสุด</button>
          </div>
          {usagePeriodDays > 0 && <div className="muted" style={{ fontSize: 11, marginBottom: 10, marginTop: -4 }}>รวม {usagePeriodDays} วัน</div>}

          {!usageRows.length ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,.xls,.xlsx,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) importUsageFile(f); e.target.value = ''; }}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="btn-outline"
                style={{ width: '100%', padding: 12, borderRadius: 10, fontSize: 13.5, fontWeight: 600, minHeight: 46 }}
              >
                ↑ เลือกไฟล์ — รายงานการใช้ยาจาก HOSxP (.xls/.xlsx) หรือ CSV
              </button>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: 'var(--bg-subtle)', borderRadius: 10, padding: '9px 12px', marginBottom: 9 }}>
                <span style={{ minWidth: 0, fontSize: 12, lineHeight: 1.4 }}>
                  <span style={{ fontWeight: 600 }}>{state.usageFileName}</span>
                  <span className="muted" style={{ display: 'block', marginTop: 1 }}>
                    ตรงเป๊ะ {nf(usageMatched)} · ไม่ตรงเป๊ะ {nf(usageFuzzy)} · ข้าม {nf(usageSkipped)} รายการ
                  </span>
                </span>
                {/* Bug fix (audit finding — tap-target sweep): no minHeight set at all. */}
                <button onClick={clearUsageImport} style={{ flex: 'none', border: 0, background: 'transparent', color: 'var(--red)', fontSize: 12, fontWeight: 600, minHeight: 44, minWidth: 44 }}>ยกเลิก</button>
              </div>

              {usageFuzzy > 0 && (
                <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: 'var(--amber-bg)', border: '1px solid var(--amber)', borderRadius: 10, padding: '11px 12px', marginBottom: 10, cursor: 'pointer' }}>
                  <input type="checkbox" checked={state.usageConfirmFuzzy} onChange={(e) => setUsageConfirmFuzzy(e.target.checked)} style={{ marginTop: 2, flex: 'none', width: 17, height: 17 }} />
                  <span style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--amber-ink)' }}>ตรวจสอบแล้วว่า {usageFuzzy} รายการที่ชื่อในไฟล์ไม่ตรงกับชื่อในระบบเป๊ะๆ จับคู่กับยาถูกตัว (ระบบเดาให้จากชื่อที่ใกล้เคียงที่สุด)</span>
                </label>
              )}

              <button
                onClick={commitUsageImport}
                disabled={!usageCanCommit || !!state.busy['usageImport']}
                className="btn-primary"
                style={{ width: '100%', padding: 14, borderRadius: 11, fontSize: 14, fontWeight: 600, minHeight: 48, opacity: usageCanCommit && !state.busy['usageImport'] ? 1 : 0.5 }}
              >
                {state.busy['usageImport'] ? 'กำลังนำเข้า…' : `นำเข้าอัตราการใช้ (${nf(usageMatched + usageFuzzy)} รายการ)`}
              </button>
            </>
          )}
        </div>
      )}

      <button
        onClick={() => go('meds')}
        className="row-interactive"
        style={{ width: '100%', textAlign: 'left', border: '1px solid var(--border)', background: 'var(--bg-card)', borderRadius: 12, padding: '13px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 56 }}
      >
        <span>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>แก้ par substock / par หน้างาน / ชั้นวาง รายตัว</span>
          <span className="muted" style={{ display: 'block', fontSize: 11.5, marginTop: 2 }}>ไปที่ "จัดการรายการยา" — แก้ได้ทุกฟิลด์ของยาแต่ละตัวในที่เดียว ({meds.length} รายการ)</span>
        </span>
        <span className="row-arrow" style={{ color: 'var(--green)', fontSize: 16, flex: 'none' }}>→</span>
      </button>
    </div>
  );
}
