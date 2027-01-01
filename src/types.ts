import type { ParForecast, ParModelInfo } from './utils/parModel';

export type Role = 'pharm' | 'tech' | 'admin';

export type Ward = 'opd' | 'ipd';

// Branded (nominal) id types — audit finding: every id in this app (med/lot/floorLot) was a
// plain `string`, so nothing stopped e.g. a function expecting (medId, lotId) from being called
// with the two arguments swapped — TypeScript happily accepts any string for any string
// parameter, and a med id and a lot id read identically to the compiler. These brands cost
// nothing at runtime (still plain strings underneath — the real Firestore doc id, completely
// unchanged) but make the compiler reject a LotId passed where a MedId is expected and vice
// versa. A value becomes branded just by reading it off a Med/Lot/FloorLot object's own `.id`/
// `.medId` field — no cast needed anywhere that already holds a real one of these records.
// The `asXxxId()` helpers below are only for the few genuine boundary points where a raw string
// first becomes one of these ids: a QR-code payload decode, a route/URL param, or similar.
export type MedId = string & { readonly __brand: 'MedId' };
export type LotId = string & { readonly __brand: 'LotId' };
export type FloorLotId = string & { readonly __brand: 'FloorLotId' };
export function asMedId(id: string): MedId { return id as MedId; }
export function asLotId(id: string): LotId { return id as LotId; }
export function asFloorLotId(id: string): FloorLotId { return id as FloorLotId; }

export interface Med {
  id: MedId;
  code: string;
  name: string;
  unit: string;
  dosageForm: string;
  price: number;
  had: boolean;
  // Real-world request: "เพิ่มประเภทยาตู้เย็น" — needs refrigerated storage. Deliberately its own
  // boolean flag, NOT another entry in DRUG_CATEGORIES (data/categories.ts) — cold-chain storage
  // is a cross-cutting handling requirement any drug can carry regardless of its therapeutic
  // group (insulin under "เบาหวาน", a vaccine under "ฉุกเฉิน", an injectable antibiotic under
  // "ต้านจุลชีพ" can all need a fridge at once), same reasoning as `had` (high-alert) being its
  // own flag rather than a category. Optional — every med added before this feature existed has
  // none, defaults falsy everywhere (never carried a fridge requirement) rather than needing a
  // migration write.
  fridge?: boolean;
  active: boolean; // false = not carried by this hospital (from CSV "ไม่มียาในรพ.กรงปินัง" notes)
  parSub: number;
  parFloor: number; // shelf capacity target — "Max": เติมขึ้นไปถึงจุดนี้
  floor: number;
  // Optional — missing on every med added before Min-Max existed; falls back to a fraction
  // of parFloor via floorMinOf() in selectors.ts. "Min": ต่ำกว่าจุดนี้ถือว่าต้องเติมด่วน
  // (separate from parFloor/"Max" since ต่ำกว่า par หน้างาน ≠ ถึงเวลาต้องเติมจริง ๆ — real
  // min-max par has the two as different numbers, not one target doing both jobs).
  floorMin?: number;
  /** Optional "Min" of the SUBSTOCK stage: below it the drug is close enough to running out of the central-warehouse supply that
   * an emergency requisition should be prepared (below par alone only means "include it in the normal round"). Unset → 50% of
   * parSub via subMinOf() in selectors.ts — about one normal requisition cycle of cover on a 2-week round. */
  subMin?: number;
  bin: string;
  used30: number;
  usedPrev30: number;
  // Real-world report: a screenshot of ReconcileScreen's "ตรวจสอบความครบถ้วนของการตัดยอด" panel
  // showing 100+ "ตัดไม่ครบ" items a day, almost all emergency/ICU injectables (Adenosine,
  // Amiodarone, Dopamine, Magnesium Sulfate, KCl, ...) — followed by "พัฒนาระบบนำเข้า hosxp ให้
  // แม่นยำที่สุด...เพื่อที่จะได้รู้ว่ายาตัวไหนที่มีการตัดจ่ายยาจริง แต่ยังไม่มีชื่อยาในแอพ หรือยาตัวตัวไหน
  // ที่มีชื่อในแอพ แต่ไม่สามารถตัดจ่ายได้เกิดจากอะไร". Root cause: every "is this med regularly
  // dispensed, so NOT seeing a deduction for it today is worth flagging" check in the app used
  // to be the crude `used30 > 0` — true for ANY med with even one real dispense in the last 30
  // days, which is also true of a drug genuinely kept in stock for a rare emergency (stocked
  // for a refer-back case from รพ.ยะลา, say) that might only move once or twice a month. Those
  // real but sporadic drugs dominated the "ตัดไม่ครบ" list every single day, drowning out the
  // handful of GENUINE name-mismatch problems the whole panel exists to surface.
  //
  // dispenseDays30 is a real FREQUENCY signal instead of a quantity one: the count of distinct
  // real calendar days within the last 30 that this med actually got a reconcile_hosxp
  // deduction (a multi-day Monday-catch-up batch counts each of its real covered days
  // separately, same "spread across real days" convention weekdayPattern/peakDayQty already
  // use — see their own doc comments). Computed by recomputeUsageStats() (AppContext.tsx) and
  // scripts/recompute-usage-stats.mjs in the SAME pass that already computes used30/usedPrev30
  // (no extra read). isRegularlyDispensed() (selectors.ts) is the one place this gets turned
  // into a yes/no "expect this to move today" verdict — always read through that, never this
  // field directly, so every detector (fetchReconcileGaps/notDeductedLatestDay/
  // hosxpMissReasons) stays consistent and the threshold only ever needs tuning in one place.
  // Optional — undefined until the first recompute run after this field shipped; readers treat
  // that the same as "not yet classified" (see isRegularlyDispensed()'s own fallback).
  dispenseDays30?: number;
  /** How often HOSxP dispensed MORE than the app had on this shelf since its last floor count, over the last 14 days: distinct days, units short, and
   *  when it last happened. Proof that the recorded shelf number was too low (a refill or a receive was not entered). Written only by the nightly
   *  scripts/recompute-usage-stats.mjs; read through shelfShortages() (selectors.ts), which drops it once the shelf has been counted again. */
  shortDays14?: number; shortQty14?: number; shortLastTs?: number;
  volatility: number;
  // Optional in truth even though every current write path (addMed, seed.ts) sets it — a
  // hand-edited Firestore doc or a future import path could still omit it, and CountScreen
  // used to divide against it unconditionally (Date.now() - undefined = NaN, rendered
  // literally as "นับล่าสุด NaN วันก่อน"). Marked optional so that gap can't silently reopen.
  lastCountTs?: number;
  // Same idea as lastCountTs but for a substock cycle count (see commitSubCount in
  // AppContext.tsx) — kept as its own field rather than reusing lastCountTs because floor and
  // substock are counted independently (different screens, different staleness clocks); folding
  // them into one timestamp would make a fresh floor count wrongly read as "substock just
  // verified" too, or vice versa.
  lastSubCountTs?: number;
  // Optional — missing on every med seeded before wards existed. Never read `.ward`/
  // `.noSubstock` directly; always go through `wardOf()`/`usesSubstock()` in selectors.ts so
  // old docs default correctly (opd / has substock) without a one-time migration write.
  ward?: Ward;
  // ยาน้ำ/ยาพ่นบางตัวไม่มีขั้น substock เลย — เบิกจากคลังใหญ่มาลงชั้นวางหน้างานตรง ๆ. Toggled
  // per med (see MedsScreen), not a whole drug-class rule, since it varies item by item.
  noSubstock?: boolean;
  // จำนวนหน่วยต่อกล่อง/แพ็ค สำหรับยาที่ต้องเบิกเป็นกล่องเท่านั้น (เบิกเข้า substock จากคลังใหญ่,
  // หรือเติมยาหน้างานจาก substock) — เมื่อตั้งค่านี้ไว้ จำนวนที่ระบบแนะนำ/บวกลบทีละขั้นจะปัดขึ้นให้
  // ลงตัวเป็นกล่องเสมอ (ดู packStep()/suggestTransferQty() ใน selectors.ts) แทนขั้นทั่วไปแบบ
  // 1/10/100 ตามขนาดตัวเลข. Optional — ยาส่วนใหญ่เบิกเป็นเม็ด/ชิ้นเดี่ยว ไม่มีขนาดกล่องบังคับ.
  packSize?: number | undefined;
  // `shared: true` = OPD and IPD draw on the SAME physical pool for this drug (the real
  // workflow for most one-day-dose meds: IPD pulls straight off the OPD shelf) — one
  // floor/par/lots/used30 serves both, and it shows up under both ward tabs. Set either by
  // mergeWardMeds()/mergeAllWardPairs() (folding a still-separate OPD+IPD pair into one
  // record) or in bulk by shareAllMeds() — for a formulary that never had separate IPD
  // records to begin with, there's nothing to fold in, just this flag to flip. `binIpd`, if
  // set, is a distinct IPD-side shelf code; left unset, `binFor()` in selectors.ts shows the
  // same one `bin` for both wards, which is exactly right when there's only ever been one
  // shelf. A med WITHOUT `shared` (kept on genuinely separate locked/ward-specific stock,
  // e.g. IPD's injectable cabinet — see WardMoveScreen) is unaffected: still one `ward`, one
  // `bin`, business as usual. Always go through isSharedMed()/matchesWard()/binFor() in
  // selectors.ts rather than reading `shared`/`binIpd` directly.
  shared?: boolean;
  binIpd?: string;
  // Set on the LOSING side only, by the same mergeWardMeds()/mergeAllWardPairs() write that
  // sets `active: false` — records which surviving med's id this one's stock was folded into,
  // so fetchFloorLedger/fetchSubstockLedger/SubstockCardScreen's hasNameTwin (AppContext.tsx,
  // SubstockCardScreen.tsx) can tell "this inactive same-name med is the known, intentional
  // merge-away half of a ward pair — its untagged old tx history should still count toward the
  // survivor's ledger" apart from "this inactive same-name med is an unrelated, accidental
  // duplicate deactivated for some other reason — its history must NOT bleed into this one's."
  // Never set any other way; a med with no `mergedInto` is just an ordinary (active or
  // deactivated) record, same as before this field existed.
  mergedInto?: string;
  // Substock's own shelf/rack code — the back-room counterpart to bin/binIpd (which are both
  // FLOOR codes). Its own field rather than reusing bin: floor and substock are two separate
  // physical rooms with their own independent code grid (see SUB_LOCS in data/locations.ts),
  // and a med's substock rack position has no reason to match, or even exist alongside, its
  // floor shelf spot. Optional — unset for every med until someone assigns a real substock
  // location via MedsScreen, and meaningless for a noSubstock med (no back-room stock at all).
  binSub?: string | undefined;
  // Therapeutic group id — see src/data/categories.ts for the fixed list this must be one of
  // (or absent). Optional because every med added before this feature existed has none; always
  // read via categoryOf() in selectors.ts so those fall back to the same "ยังไม่ระบุหมวด" bucket
  // instead of being invisible in a category-grouped/filtered view.
  category?: string | undefined;
  // Real-world request: "แยกยากินกับยาฉีด...เพื่อง่ายต่อการเบิกยาจริงหน้างาน เพื่อไม่ให้ความสับสน" —
  // oral vs. injectable is a different cut than DRUG_CATEGORIES' therapeutic groups (a pain med
  // exists as both a tablet AND an injectable ampoule, under the same 'pain' category) and
  // nothing in the existing free-text `dosageForm`/`unit` fields is clean enough to infer this
  // from reliably (the real formulary CSV has "INJECTIONS", "Injection", "INJ", "Solution" all
  // meaning the same thing, and "SOLUTIONS" alone is genuinely ambiguous between an IV solution
  // and an oral one) — see data/routeSuggest.ts's own comment for exactly why this needed an
  // explicit field instead of an on-the-fly guess everywhere it's used.
  //
  // Real-world request: "ตอนนี้หน้าจัดการรายการยา ประเภทยามีเพียงยากิน ยาฉีด และอื่นๆ แต่ยังไม่มี
  // ยาพ่น ยาทาภายนอก ยาหยอดตา ยาป้าย ยาหยอดหู" — 'other' used to be the catch-all for every one of
  // these (the comment here literally used to list them as examples of what 'other' swallowed).
  // Each now gets its own real bucket instead — see data/routes.ts (ROUTES) for the single
  // source of truth on the full list/order/Thai label, shared by MedsScreen's chips,
  // TransferScreen's route-grouped list, and the printed pick-list's route grouping, so adding
  // or renaming a route only ever needs to happen in that one file.
  // 'other' now means "genuinely none of the above" (IV fluids, misc supplies, ...) — still
  // grouped under its own "📦 อื่นๆ" bucket wherever this is shown, never hidden. Optional/absent
  // (not 'other') for every med added before this feature existed or never classified — always
  // read via routeOf() in selectors.ts, which treats missing exactly like 'other', so nothing
  // becomes invisible in a route-grouped view.
  route?: 'oral' | 'injection' | 'inhaled' | 'topical' | 'eye' | 'ear' | 'paint' | 'other' | undefined;
  // Real-world request: "บริษัทยาไม่มาส่งยา ล่าช้า หรือเลิกผลิต อยู่ระหว่างสั่งยาบริษัทอื่น คลังปิด
  // ช่วงปลาย/ต้นปีงบประมาณ" — a med's supply chain can break temporarily for reasons that have
  // nothing to do with this pharmacy's own stock-management, where nothing substock/floor can
  // do (no requisition, no transfer) will actually get it back on the shelf until supply itself
  // resumes. Presence of `outOfStockSince` IS the live "is this held right now" state — never
  // read it directly, go through isOnStockHold() in selectors.ts. Kept as plain fields on Med
  // (not a separate collection) for the same reason lastCountTs/lastSubCountTs are: one more
  // flag colocated with everything else about the drug, no second listener/join needed to know
  // a med's current hold state anywhere it's checked. The actual incident HISTORY (who started
  // it, why, when it ended, how long it lasted) lives in the existing auditLog collection via
  // 'stock_hold_started'/'stock_hold_ended' entries — already a full, searchable, permanent
  // record (see AdminScreen's ประวัติ tab), so no second history mechanism was built just for
  // this.
  outOfStockSince?: number;
  outOfStockReason?: string;
  // Optional — when known (e.g. "บริษัทแจ้งว่าจะส่งได้สัปดาห์หน้า"), shown alongside the reason
  // so staff know whether to expect this soon or to actively go find a substitute now.
  outOfStockExpectedReturn?: number;
  // Real-world request: "นำข้อมูลการจ่ายยาหน้างานจริงในแต่ละวันจันทร์-ศุกร์ นำมาวิเคราะห์การใช้ยาจริง
  // เนื่องจากการใช้ยาแต่ละวันในคลินิกที่แตกต่างกัน ยาที่ใช้ในแต่ละวันก็จะต่างกัน...การคำนวณ min max
  // และ par ต้องมีความแม่นยำมากๆ" — dailyUsageRate()/suggestPar() (selectors.ts) always sized floor
  // par off a single FLAT daily average, which understates the real risk for a drug whose real
  // usage spikes hard on one specific weekday (a clinic day — see data/clinics.ts) and sits low
  // the rest of the week: floor par sized off the flat average can run out mid-morning on that
  // one day even though it "should" have covered floorCoverDays worth of the average rate.
  // weekdayPeakFactor is how many times higher that drug's real busiest weekday is than its own
  // weekly average (1.0 = genuinely flat across weekdays — no adjustment), computed by
  // analyzeWeekdayUsage() (AppContext.tsx) from real reconcile_hosxp tx history (the only source
  // with a real per-dispense date). Optional and NEVER a guess from
  // thin data — analyzeWeekdayUsage() only ever sets this for a med with enough real weekday
  // occurrences to trust (see its own MIN_OCCURRENCES_PER_WEEKDAY), and only applies it to FLOOR
  // par — substock's much longer ~2-week requisition cycle already naturally absorbs a single
  // weekday's spike, so sizing IT off a peak-day rate would just oversize it for no real benefit.
  weekdayPeakFactor?: number | undefined;
  // Which weekday (1=จันทร์..5=ศุกร์, same Date.prototype.getDay() convention data/clinics.ts
  // uses) weekdayPeakFactor above was computed from — shown alongside the bare multiplier (e.g.
  // "×2.4 (อังคาร)") so an admin reviewing it sees WHY, not just an unexplained number, and can
  // cross-reference it against data/clinics.ts's own real clinic schedule.
  weekdayPeakDay?: number | undefined;
  // Follow-up to weekdayPeakFactor — ผู้ใช้ถามว่า "มีอะไรตกหล่นบ้างจากที่เสนอ" หลัง merge รอบแรก
  // แล้วขอให้ทำทั้งหมด. How many distinct real calendar days of reconcile_hosxp history
  // weekdayPeakFactor/weekdayPeakDay above were actually computed from (always the SMALLEST of
  // the 5 weekdays' own occurrence counts, i.e. the least-confident weekday in the set — showing
  // the floor of confidence, not an inflated average across weekdays with very different amounts
  // of history). Shown alongside the factor (e.g. "×2.4 — จากข้อมูล 8 ครั้ง") so an admin can
  // judge for themselves whether to trust a borderline case (right at MIN_OCC_PER_WEEKDAY) versus
  // a well-established one (a full LOOKBACK_DAYS of occurrences), instead of taking the bare
  // multiplier on faith.
  weekdayPeakOccurrences?: number | undefined;
  // Follow-up to weekdayPeakFactor — the FULL per-weekday ratio-to-average shape (Mon..Fri, same
  // order every time), not just the single busiest day. suggestPar() only ever needs the one
  // peak ratio (sizing floor par for the worst single day already safely covers every other,
  // lower day within the same cover-days window — see suggestPar()'s own comment), so this is
  // purely an ADMIN-FACING visibility improvement: a drug genuinely busy on two different clinic
  // days (not just one) previously only ever showed its single highest day here, silently hiding
  // that a second day is ALSO meaningfully elevated. Written together with weekdayPeakFactor/Day/
  // Occurrences by analyzeWeekdayUsage() whenever there's enough data for every weekday, even for
  // a med whose peak alone doesn't clear MEANINGFUL_FACTOR (so the insight panel can still show
  // "genuinely flat" honestly instead of nothing) — but weekdayPeakFactor/Day themselves still
  // stay unset in that case, exactly as before.
  weekdayPattern?: number[] | undefined;

  // Real-world request: "ยาบางตัว min max par ไม่เหมาะสมกับยาตัวนั่น เนื่องจากบางที่จำนวนยาในการใช้
  // 1 ครั้ง เยอะกว่าค่า min max ปัจจุบันอย่างมาก" (เช่น phenytoin 100 mg สั่ง 3 เดือน 270 เม็ดใน 1
  // เคส ดังนั้นยาก็ต้องเบิกฉุกเฉินหน้างานจริง) — weekdayPeakFactor above only ever corrects for a
  // REGULAR, repeating weekday pattern (a clinic that's predictably busier every Tuesday); a
  // single large one-off prescription (a long-cover refill, a bulk IPD order) is a different
  // shape of risk entirely — infrequent, maybe only once a quarter, but big enough in ONE real
  // calendar day to blow straight through a par sized off the smoothed 30-day average alone.
  // peakDayQty is the single highest real one-day reconcile_hosxp total seen for this drug within
  // ("day" = REFILL INTERVAL: the shelf is refilled on business mornings only, so a Friday carries the Saturday + Sunday that follow it — see
  // utils/refillIntervals.ts; this hospital dispenses at weekends and attaches that data on Monday as one Fri–Sun file)
  // the lookback window (see analyzeWeekdayUsage() in AppContext.tsx — same scan, longer window).
  //
  // Real-world report (follow-up): a concrete case (METFORMIN - PL 500 mg.) where a single
  // 11,514-เม็ด day — ~17x every other real day for that drug (all under 700) — drove Max/Min
  // straight to roundStep(11,514)=11,600 / roundStep(11,514÷2)=5,800, completely overriding the
  // admin's own intended ~4-day shelf coverage. suggestPar() (selectors.ts) no longer clamps off
  // this raw field directly — see peakDayP90Qty below, which it reads instead — but peakDayQty/
  // peakDayDate themselves are kept exactly as before (the honest "worst single day we've ever
  // actually recorded, and when") purely for admin awareness: SettingsScreen's peak-day insight
  // panel still shows them, still flags when this raw figure would exceed the med's current Max,
  // so a real recurring emergency-sized risk is never silently hidden — it just no longer
  // silently resizes Max/Min on its own the moment a single anomalous day appears.
  peakDayQty?: number | undefined;
  // The real calendar date (ISO, YYYY-MM-DD) peakDayQty above came from — shown alongside the
  // bare number so an admin reviewing it can judge plausibility (a genuinely huge one-time refill
  // vs. a suspicious data-entry spike) instead of taking it on faith, same reasoning as
  // weekdayPeakDay.
  peakDayDate?: string | undefined;
  // Real-world follow-up to peakDayQty above: a SINGLE unusually large day (a data-entry spike,
  // or a genuine but non-recurring bulk refill) used to become the par-sizing clamp outright via
  // peakDayQty — for a drug whose ordinary days are otherwise nowhere close, that one outlier
  // dominated Max/Min completely, overriding the admin's own intended shelf-coverage days. This
  // is the 90th percentile of every real per-day reconcile_hosxp total within the same
  // PEAK_LOOKBACK_DAYS window peakDayQty uses (see analyzeWeekdayUsage(), AppContext.tsx, and
  // percentile() in selectors.ts for the exact nearest-rank calculation) — with the ~20-25 real
  // dispense days a typical drug has in that window, the 90th percentile naturally excludes the
  // single most extreme day (only ~2-3 days ever sit above it) while still tracking a genuinely
  // elevated level if SEVERAL days were actually that busy, not just one. suggestPar() clamps
  // floor/sub par to this instead of the raw peakDayQty now; falls back to peakDayQty itself
  // when this hasn't been computed yet (a med that predates this field, or hasn't had
  // analyzeWeekdayUsage() run since it shipped — self-corrects within about a day, same
  // "noisier-but-never-invisible" transition every other field like this in this app uses).
  peakDayP90Qty?: number | undefined;
  /** From real HOSxP history (last ~13 weeks, by refill interval): the 95th percentile of the total used over N business days in a row, for
   * N = 1…20 (index N−1) — see utils/demandWindows.ts. suggestPar() keeps the shelf Max ≥ the figure for its own cover window and the shelf
   * Min ≥ the 2-day figure. Written by analyzeWeekdayUsage() / scripts/recompute-usage-stats.mjs; absent until 20 business days of history. */
  demandP95ByWindow?: number[] | undefined;
  /** Mean demand per business day over the last 10 covered business days (utils/demandWindows.ts recentDailyMean). parSuggestionDailyRate()
   * takes the higher of this and the 30-day rate, so a rising demand is followed within two weeks. */
  recentDailyRate?: number | undefined;
  /** 90th percentile of one business day's demand (zero days included) over the same history as demandP95ByWindow — utils/demandWindows.ts
   * demandDayP90. suggestPar() keeps a substock-backed shelf Max ≥ this × the shelf cover days and its Min ≥ this × 2. */
  demandDayP90?: number | undefined;
  /** Like demandP95ByWindow but over ~6 months and windows 1…30 business days (utils/demandWindows.ts demandP95Long); absent until ~3 months of
   * history. suggestPar() keeps the substock par ≥ the figure for the substock cycle. */
  demandP95Long?: number[] | undefined;
  /** What a busy stretch of this drug uses, from the nightly model (utils/parModel.ts): the suggested Min, Max and substock Max come from it. Written only by
   * scripts/recompute-usage-stats.mjs; absent until ~4 weeks of history, when the older rules in parBreakdown() decide. */
  parForecast?: ParForecast | undefined;
  /** Min/Max/par set by the team for a reason the usage figures cannot see (shelf space, a coming change): the weekly automatic update leaves this drug alone. */
  parLocked?: boolean | undefined;
  /** The most the shelf place of this drug has been found to hold, in the drug's unit: what stood there when someone said "ชั้นเต็มแล้ว". Limits what is suggested
   * and printed (shelfParFor in selectors.ts), never the stored Max; raised by itself when a refill puts more there. */
  shelfCap?: number | undefined;
  /** What really left the substock per CALENDAR day, whatever the route: from the requisition sheets (Oct–Dec 2026) and, once the app's own counts reach
   * far enough, from utils/substockOutflow.ts. `at` = the count it was measured up to. Raises the suggested substock Max, never lowers it. */
  outflow?: { perDay: number; at: number } | undefined;
  // Real-world request (follow-up): "แทนที่ volatility (พิมพ์มือ) ด้วยค่าคำนวณจากความแปรปรวนจริง" —
  // `volatility` above has always been a number an admin TYPES by hand (clampVolatility()'s own
  // doc comment, AppContext.tsx/selectors.ts), with nothing but their own impression of "how
  // erratic is this drug" behind it. usageCv is the real coefficient of variation (population
  // stdev ÷ mean) of this drug's actual per-day reconcile_hosxp quantities within the SAME
  // PEAK_LOOKBACK_DAYS window peakDayP90Qty uses (same per-day map, analyzeWeekdayUsage() in
  // AppContext.tsx — no extra read), computed only once at least 2 real dispense days are on
  // record (a single day gives no variance at all, not a true zero). suggestPar() (selectors.ts)
  // derives a MINIMUM volatility floor from this real figure and takes whichever of that or the
  // admin's own typed `volatility` is HIGHER — never lets a stale/optimistic manual guess undercut
  // what the actual dispensing history says this drug really does, while still letting an admin
  // deliberately raise it further for a known future risk no history could show yet (an expected
  // outbreak, a new ward opening). Optional — undefined until the first analyzeWeekdayUsage() run
  // after this field shipped, or for a drug with under 2 real dispense days on record; `volatility`
  // alone (unchanged) governs in either case, same "noisier-but-never-invisible" self-healing
  // transition every field like this in this app uses.
  usageCv?: number | undefined;
  // Real-world request (follow-up): "ไม่ให้ต้องเบิกยาฉุกเฉินจากคลังบ่อย" — every signal suggestPar()
  // reads elsewhere is a FORECAST (an estimate of what demand will probably look like); this one
  // is the opposite — real, already-happened GROUND TRUTH that a forecast was wrong. Counts how
  // many of the last 30 real calendar days this med's floor stock actually ran out (its medId
  // showed up in that day's `DailyMetrics.stockoutMedIds` — see collect-daily-metrics.mjs/
  // types.ts), independent of whatever Max/Min suggestPar() would have recommended at the time.
  // Written ONLY by scripts/recompute-usage-stats.mjs (reads the `dailyMetrics` collection, a
  // small bounded 30-day query the cron script already runs once a day — same window
  // ReportScreen's stability tab already fetches for recurringStockouts(), so this reuses an
  // existing read pattern rather than adding a new one to the per-reconcile client path).
  // Deliberately NOT computed by the client's analyzeWeekdayUsage() — dailyMetrics itself only
  // ever updates once a day, so recomputing this more often than that would just re-read the same
  // rows for no new information. suggestPar() applies an extra safety-margin boost once this
  // crosses a real-recurrence threshold (see its own comment) — a drug that keeps running out for
  // real, no matter how "sufficient" the forecast said it was, is evidence no formula should be
  // allowed to argue with. Optional — unset (or cleared back to undefined) whenever a med has had
  // no real floor stockout in the last 30 days. A shelf at 0 in the app on days HOSxP kept dispensing the drug as usual is a wrong record, not a
  // stockout, and is left out (realStockoutDays in that script).
  recentStockoutDays30?: number | undefined;
  // Real-world request: "อยากให้มีระบบตรวจชื่อยาจากใบ hosxp และชื่อยาจากแอพที่แม่นยำมากกว่านี้" —
  // matchHosxpMed() (selectors.ts) is deliberately conservative (exact match after whitespace/
  // punctuation normalization, or a single-candidate substring fallback — never fuzzy/semantic
  // guessing, since a wrong match deducts stock from the wrong drug). When a med's real HOSxP
  // export spelling is a genuine, recurring variant that normalization alone can't bridge (an
  // abbreviation like "PCM" for "Paracetamol", a dosage form HOSxP always appends that this
  // app's own name doesn't carry), the only fix used to be renaming the med itself — which loses
  // whatever display name this app's own staff actually prefer. This lets an admin register a
  // known HOSxP spelling once (MedsScreen's "แก้ไขข้อมูลยา" form), matched with EXACTLY the same
  // normalize-then-compare rule as the med's own `name` — still zero fuzzy logic, same safety
  // bar, just one more string allowed to count as "this drug." Optional — every med has none
  // until an admin adds one; matchHosxpMed() treats a missing/empty list exactly as before this
  // field existed.
  hosxpAliases?: string[] | undefined;
  /** Names this drug had before it was renamed (newest last, at most 9): movements keep the name of their day, so the stock cards look these up too. */
  prevNames?: string[] | undefined;
  // Real-world request: before this app, ใบเบิกยา (the requisition sent to คลังยาใหญ่) came from
  // a Google Sheet that listed each drug's own CENTRAL-WAREHOUSE code — a different number from
  // this app's own auto-generated `code` (MED-0001, ..., internal-only — printed on shelf-label
  // QRs, never actually used by the warehouse; see printWarehouseRequestList's own comment,
  // AppContext.tsx). The warehouse staff who release stock look items up by THEIR code, not by
  // drug name or this app's internal one — without it, ใบขอเบิกจากคลังใหญ่ gives them nothing to
  // cross-reference against their own system. Free text (not every med has been assigned one
  // yet, and the format isn't this app's to validate) — printed on ใบขอเบิกจากคลังใหญ่ (the one
  // document that actually leaves this pharmacy for the warehouse) and shown on the meds list/
  // receive screen for day-to-day lookup; absent entirely for a med nobody has entered it for
  // yet, same "optional, no migration needed" convention as every other field added after this
  // formulary's initial seed.
  whCode?: string | undefined;
  // Real-world request: "เดิมการปริ้นใบเบิก จะปริ้นจาก gg sheet...อยากให้แอพสามารถปริ้นออกมาโดยข้อมูล
  // จากการปริ้นแบบเดิมยังครบ" — the hospital's own 4 paper requisition sheets (ใบเบิกยาเม็ด/ยาน้ำ/
  // ยาฉีด/ยาใช้ภายนอก) are a DIFFERENT cut than Med.route (routes.ts): 'oral' alone covers both
  // tablets AND oral liquids/syrups, which the hospital's own process always submits as two
  // separate physical sheets to the warehouse. Asked directly which to use for the split —
  // user said "แยกประเภทยาตามข้อมูลที่ผมส่งให้เลยครับ" (use the sheets' own category, not a new
  // guess from dosageForm/unit). Backfilled from scripts/data/warehouse-codes.csv's own
  // `category` column via scripts/backfill-req-categories.mjs (exact 1:1 match by whCode — no
  // fuzzy name matching needed, since whCode is already a verified match from
  // backfill-warehouse-codes.mjs). See data/reqCategories.ts for the single source of truth on
  // the 4 values/labels/order. Optional — absent for every med with no whCode match yet (or
  // added since), same "no migration needed" convention as whCode/route/category above; always
  // read via reqCategoryOf() in selectors.ts so an unset one falls back to a visible "ยังไม่ระบุ"
  // bucket on the printed sheet instead of being silently dropped.
  reqCategory?: 'tab' | 'liquid' | 'injection' | 'external' | undefined;
}

export interface Lot {
  id: LotId;
  code: string;
  medId: MedId;
  // Optional since real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวันหมดอายุ...เนื่องจาก
  // ตอนนี้ภาระหน้างานหนัก...หากในอนาคตคงที่แล้วค่อยใส่ lot และ exp แบบเต็มรูปแบบ" (the hospital is
  // short-staffed right now and wants receiving fast enough to skip lot/expiry for most drugs,
  // filling them in only for low-turnover ones worth the extra typing). Every FEFO sort already
  // treats a missing exp as "sorts last" (fefoLot/fefoFloorLot, selectors.ts — never picked as
  // most-urgent over a lot with a real, known expiry), and expiry-risk valuation
  // (categoryStats, selectors.ts) simply can't assess risk it has no date for, so it's excluded
  // rather than guessed at.
  lotNo?: string | undefined;
  exp?: number | undefined;
  qty: number;
  loc: string;
}

// Mirrors the shape of substock's `lots`, but for stock already moved onto the ward floor —
// a SEPARATE collection, deliberately never merged into `lots`. The floor previously had no
// lot/expiry record at all: commitTransfer() only ever incremented Med.floor as a flat number,
// and the daily HOSxP dispensing deduction in commitReconcile() has zero batch detail since
// HOSxP's own source data carries none. That meant FEFO and expiry-risk tracking silently
// stopped covering the floor — the exact point drugs are actually handed to patients.
//
// This collection is purely additive: `Med.floor` stays the one authoritative "how much is on
// the shelf" number everywhere it's already read (SubstockCardScreen, ReceiveScreen par
// calculations, TransferScreen's availability checks, etc.) — nothing reads floorLots to
// answer "how much floor stock is there", only "how much of it is which batch, expiring when".
// Reusing the existing `lots` collection with a stage flag was considered and rejected: subQty()
// sums ALL lots for a med to mean "substock quantity" in many places, and every one of those
// call sites would need auditing to exclude floor-stage lots — a sprawling, easy-to-miss-one-
// spot change. A separate collection has no such risk by construction.
//
// Best-effort by nature: a doc's `qty` can drift from the truth over time (HOSxP dispensing has
// no lot detail, so commitReconcile() deducts via its own FEFO guess across floor lots, and that
// guess can be wrong when real-world picking wasn't actually FEFO) — never treated as exact, only
// as an expiry-risk signal strictly better than no floor-side lot data at all.
export interface FloorLot {
  id: FloorLotId;
  medId: MedId;
  // Optional for the same real-world reason as Lot.lotNo/exp above — a floor lot transferred
  // from an unrecorded-lot substock lot simply carries the same unknown lot/expiry forward.
  lotNo?: string | undefined;
  exp?: number | undefined;
  qty: number;
}

export type TxType =
  | 'adjust' | 'return' | 'damaged' | 'expired' | 'count' | 'reconcile_hosxp'
  | 'transfer_to_floor' | 'receive_from_central' | 'receive_pending'
  | 'ward_move_out' | 'ward_move_in';

export interface Tx {
  id: string;
  type: TxType;
  name: string;
  // Optional because every tx logged before this field existed has none — always fall back
  // to matching by `name` for those. Added because `name` alone stopped being a unique
  // pointer back to one Med the moment the OPD/IPD ward split let two Med records share a
  // name (see wardOf/Ward) — anything that needs "which exact drug record was this?" (the
  // substock card ledger, a future audit drill-down) should prefer medId when present.
  medId?: string;
  qty: number;
  unit: string;
  by: string;
  ts: number;
  reason?: string;
  note?: string;
  loc?: 'floor' | 'substock';
  from?: string;
  to?: string;
  // Real-world explanation: "เช้าวันจันทร์จะตัดยอดหน้างานโดยแนบไฟล์ ของวันศุกร์ เสาร์และอาทิตย์ เป็น
  // จำนวน 3 วัน" — only ever set on a 'reconcile_hosxp' row, carrying the REAL calendar-day span
  // (ISO, YYYY-MM-DD, inclusive) this reconcile's qty represents, which can differ from `ts` (the
  // moment the admin actually clicked commit — always "today," even for a Monday catch-up). A
  // row from before this field existed has neither — every reader treats that as a single day
  // equal to isoDate(ts), the same assumption this app always made. See
  // AppState.hosxpCoveredFrom/hosxpCoveredTo's own doc comment for the full "why".
  coveredFrom?: string;
  coveredTo?: string;
  // Bug fix (data integrity): only ever set on a 'reconcile_hosxp' row, and only when it differs
  // from `qty` — commitReconcile() (AppContext.tsx) clamps the live floor at 0 (a med can't go
  // negative), so a day HOSxP reports dispensing MORE than this med's current floor actually
  // holds (a stale/lagging floor count, or a big multi-day Monday catch-up file against a
  // fast-moving drug) used to silently log `qty` as the SMALLER clamped amount — correct for
  // the floor balance itself, but WRONG for every downstream reader that takes `qty` to mean
  // "how much HOSxP really reported dispensing": recomputeUsageStats()/scripts/recompute-usage-
  // stats.mjs (used30/usedPrev30, which feeds suggestPar() — understating usage on exactly the
  // meds running low enough to hit this clamp quietly suppresses their own reorder suggestion)
  // and scripts/collect-daily-metrics.mjs's daily "จ่ายจริงรวม (HOSxP)" KPI total. `qty` itself
  // is deliberately left as the real floor delta (never changed) — scripts/check-stock-drift.mjs
  // replays every tx's `qty` to verify it against the live floor, so `qty` has to keep meaning
  // "what actually happened to floor," not "what was reported." `reportedQty` is the one true
  // HOSxP-reported number for the two usage-stat readers above to prefer when present; a row
  // from before this field existed (or where no clamp fired) has none — every reader falls back
  // to `Math.abs(qty)`, the same number it always read.
  // Also on a 'receive_from_central' row whose goods a count had already taken in (qty 0): how much came. See utils/countedGoods.ts.
  reportedQty?: number;
}

export interface User {
  id: string; // Firebase Auth uid
  username: string; // lowercase, unique — login identifier (mapped to a synthetic email under the hood)
  name: string;
  role: Role;
  dept: string;
  active: boolean; // false = pending admin approval, or deactivated
  createdAt: number;
  lastLogin: number | null;
  // Account-lifecycle stamps, written by an Admin (firestore.rules already lets an admin write any
  // field other than an out-of-enum role/active). `lastLogin` can NOT tell a never-approved signup
  // from a disabled account: it's stamped on every successful sign-in, including a pending
  // account that merely tried to log in. These do. Absent on legacy docs (see userStatusOf).
  approvedAt?: number | null;
  disabledAt?: number | null;
  rejectedAt?: number | null;
  rejectReason?: string | null;
  /** Set by the adminResetPassword Cloud Function; the app forces a new password while true. */
  mustChangePassword?: boolean;
  passwordResetAt?: number | null;
  passwordResetBy?: string | null;
  /** Earlier display names (newest last, max 10) — kept when an admin renames the account so the activity counts that older history rows carry under the old name still add up. */
  previousNames?: string[];
}

export type AuthStatus = 'loading' | 'signedOut' | 'pendingApproval' | 'signedIn';
export type AuthMode = 'login' | 'register';

export type AuditType =
  | 'login' | 'user_registered' | 'user_approved' | 'user_rejected' | 'user_password_reset' | 'user_role_changed' | 'user_status_changed' | 'user_edited' | 'par_updated'
  | 'receive_rejected'
  // Formulary management (see MedsScreen/AppContext.tsx addMed/updateMedFull/toggleMedActive/
  // deleteMed) and the manual-QR-entry fallback (qrDecodedImpl) — both log via the same
  // logAudit() as everything else above, but were missing from this union even though
  // AdminScreen's TYPE_LABEL already had display labels for all of them.
  | 'med_added' | 'med_edited' | 'med_status_changed' | 'med_deleted' | 'qr_manual'
  // Logged once per commitReconcile() run that skipped ambiguous/unmatched HOSxP rows — see
  // its doc comment in AppContext.tsx and ReconcileScreen's "ยาที่หลุดบ่อย" panel, which
  // aggregates these across recent runs so a name that keeps failing to match stays visible
  // instead of being a fresh, easy-to-miss surprise every single day.
  | 'hosxp_unmatched'
  // Logged once per commitReconcile() run that found any hosxpMissReasons() entry (selectors.ts)
  // — the OTHER direction from hosxp_unmatched above: a med this app carries that regularly
  // dispenses but got no deduction from THIS file, with the specific reason (zero_qty/
  // not_in_file/ambiguous). hosxpMissReasons only ever runs live, pre-commit, against the
  // currently-loaded file — without this, that reasoning vanished the moment the file was
  // committed, leaving no way to tell later whether a given med keeps genuinely falling
  // through for the SAME reason every time (worth fixing) or just had an unlucky one-off.
  // ReconcileScreen's own retrospective panel aggregates these across recent runs the same
  // way it already does for hosxp_unmatched. See commitReconcile()'s own write site for the
  // exact note format.
  | 'hosxp_miss_reasons'
  // Logged once per commitReconcile() run (when anything was left undeducted or unmatched): the
  // covered date range plus EVERY reason a regularly-dispensed med got no deduction — including
  // zero_qty (which hosxp_miss_reasons above deliberately leaves out) — so ReconcileScreen's month
  // calendar can say WHY a day's med wasn't cut, long after the file itself is gone. Note format:
  // line 1 summary, line 2 'YYYY-MM-DD..YYYY-MM-DD', line 3 '[kind] med name | ...', line 4 the raw
  // file names that matched no med ' | '-joined.
  | 'hosxp_day_report'
  // Logged once by resetAllStockLedgers() (AppContext.tsx) — the admin-only, typed-confirmation
  // "start the system over" action that permanently deletes every tx document (the substock
  // card ledger, report/turnover stats, usage-rate history for par suggestions) without
  // touching current floor/lot quantities. Its own audit entry survives that deletion (it's
  // logged to the separate auditLog collection, not txs) — the one durable record that this
  // ever happened, and by whom.
  | 'stock_ledger_reset'
  // Logged once by resetAllQuantities() (AppContext.tsx) — same go-live-reset shape as
  // stock_ledger_reset above, but the opposite half of the data: zeroes every med's `floor`
  // and deletes every `lots` document (so substock, which is only ever the sum of lot.qty,
  // goes to 0 too), without touching a med's name/code/par/bin/price/etc. Used when the
  // deployed quantities are still sample data and the drug list itself is already real.
  | 'quantity_reset'
  // Logged by startStockHold()/endStockHold() (AppContext.tsx, MedsScreen's "ยาขาดชั่วคราว"
  // toggle) — the full permanent history of every temporary-stockout incident (who flagged it,
  // why, when it ended, how long it lasted), since the live state on Med.outOfStockSince only
  // ever holds the CURRENT incident, if any. See Med.outOfStockSince's own doc comment.
  | 'stock_hold_started' | 'stock_hold_ended'
  // Logged by scripts/check-stock-drift.mjs — the automated daily GitHub Actions job that
  // compares every active med's live floor/substock against what the tx log actually accounts
  // for since its last run (see that script's own header comment). Never written by the app
  // itself (no in-app action produces this), so it never needs an entry in the FLOOR_LEDGER_
  // TYPES/SUBSTOCK_LEDGER_TYPES tx classification — it's a report ABOUT the ledger, not a
  // transaction against it.
  | 'stock_drift_detected'
  // Logged by the idle-timeout auto-logout (AppContext.tsx, IdleLogoutWarning.tsx) — the only
  // logout path that happens with nobody at the keyboard to have actually chosen it, so it gets
  // its own durable trail of who was signed out and when, distinct from an ordinary 'login'.
  | 'idle_logout'
  // Logged by repairMedCountTsIssues() (AppContext.tsx, AdminScreen's "ตรวจสอบและซ่อมแซมข้อมูล
  // วันที่นับสต็อก" tool) — real-world request: a floor-count commit kept failing with a
  // generic "บันทึกไม่สำเร็จ" for one specific med, traced to its lastCountTs/lastSubCountTs
  // field holding something other than a real number (firestore.rules requires either field be
  // `is number` WHENEVER PRESENT — see meds.update's isActive() branch — so a malformed value
  // rejects every future write to that med, not just this field, with no specific error code
  // toastErr can name). deleteField()s whichever field was bad, restoring the honest "never
  // counted" state rather than guessing a replacement number.
  | 'med_data_repair'
  | 'reconcile_range_fixed'
  | TxType;

export interface AuditEntry {
  id: string;
  type: AuditType;
  by: string;
  ts: number;
  note: string;
}

/** What the person says about goods typed in without a slip file: accepted by the warehouse, not yet, or lent by another hospital. */
export type RecvKind = 'ok' | 'wait' | 'loan';
/** One entry as it is about to be saved, for the question before saving (components/SaveReviewBody.tsx). */
export interface SaveReview {
  title: string;
  drug?: { id: string; name: string; code: string };
  /** in the words it was entered in ("1 กล่อง"), and `eq` the same in the drug's own unit */
  amount?: string; eq?: string;
  /** `by`: how far this entry moves the balance. Without it `to` is a counted number and stands whatever the balance does meanwhile (see SaveReviewBody). */
  moves?: { place: 'substock' | 'ชั้นหน้างาน'; from: number; to: number; by?: number; unit: string }[];
  /** `warn`: what looks wrong about this one line; such lines are listed first */
  items?: { id?: string; name: string; text: string; warn?: string | undefined }[];
  facts?: [label: string, value: string][];
  warn?: string[]; stop?: boolean;
  /** the button that saves, naming what it does */
  yes: string;
  /** a second way to save: the same entry, and something more that is true about it */
  also?: { label: string; pick: () => void };
}

export interface RecvItem {
  /** This line's transaction id, fixed before it is first sent: sent again after a lost answer, it is still received once. */
  rid?: string | undefined;
  medId: string;
  name: string;
  unit: string;
  // Optional — see Lot.lotNo/exp's own doc comment (types.ts) for why.
  lotNo?: string | undefined;
  exp?: number | undefined;
  qty: number;
  /** From an attached warehouse slip: maker and what the warehouse has left, kept in the transaction's note. */
  src?: string | undefined;
  /** Units of this line that came in earlier as an advance: `qty` is only what is new, this much closes the advance instead of adding stock. */
  settle?: number | undefined;
  /** Received before the real slip exists: the number of the advance slip ('' when there is none). Kept on the line itself so a restored receipt still knows. */
  advance?: string | undefined;
  /** Lent by this hospital: goes back there, so no slip of the warehouse ever settles it. Always together with `advance`. */
  lender?: string | undefined;
  /** What the slip charged for one pack and how many of the app's units are in it, the maker's code, and the slip's own date: kept as the drug's price history. */
  price?: { p: number; k: number } | undefined; company?: string | undefined; slipDate?: string | undefined;
  /** Slip number the line was read from. On the line, not only in the form: two slips can share one receipt, and a restored receipt keeps it. */
  no?: string | undefined;
  /** What was known when the slip was read. A number: that many receipts already stood under it, and only the lines still missing are here. true: the person said it is a
   * second delivery. Saving asks only when there is more than that by then. */
  again?: true | number | undefined;
  /** The place was counted when these goods may already have lain there. true: they were in that count, so the balance stays as it is and only the receipt is kept.
   * false: asked, or looked up, and they were not. Left out: nobody has looked yet. See utils/countedGoods.ts. */
  counted?: boolean | undefined;
}
/** One line on its way into a receipt (addRecvMany, receiveSlip): the name and unit come from the drug itself. */
export type RecvLine = Omit<RecvItem, 'rid' | 'name' | 'unit'>;

/** Goods received before the warehouse's own acceptance ("จ่ายก่อนตรวจรับ"): in stock already, the real slip still to come. Collection `advances`. */
/** One lot received from the central warehouse, as its slip charged it. Short names: a drug collects these for years in one document. */
export interface PricePoint {
  /** the movement it came in with ('' when the goods had already been received ahead of the slip) */ t: string;
  /** date of the slip, ISO */ d: string; no?: string;
  /** baht for one pack */ p: number; /** units in the pack */ k: number; /** units received */ q: number;
  /** maker's code */ c?: string; lot?: string; /** expiry, ISO */ e?: string;
}
/** medPrices/{medId}. Not Med.price: that is the selling price from HOSxP, about twice what the warehouse charges (checked on the slip of 25 Dec 2026). */
export interface MedPrices { medId: string; name: string; unit: string; points: PricePoint[]; /** movements that were cancelled afterwards */ void?: string[] }

export interface Advance {
  id: string; medId: string; name: string; unit: string; qty: number; settled: number; open: boolean; slip: string;
  /** the lot the units were booked under until their real lot is known */ lotNo: string;
  txId: string; ts: number; by: string;
  /** the hospital that lent the goods; entries from before 31 Dec 2026 do not say */ lender?: string | undefined;
  /** goods on loan: the day they were promised back, YYYY-MM-DD, once somebody has set it */ due?: string | undefined;
  /** numbers of the real slips set against it so far */ real?: string[] | undefined;
  /** how it ended, once nothing of it is waiting any more */ closedBy?: string; closedTs?: number; closedNote?: string;
}

/** One queued line in the "ตะกร้าคืนยา" (return cart) — real-world request: "ผู้ป่วย HN 1 คน
 * คืนยาหลายๆตัว...กรอกข้อมูลได้รวดเร็ว แต่ยังเก็บข้อมูลได้สมบูรณ์เหมือนเดิม". The old flow made
 * HN re-typing the bottleneck for this exact case (คนเดียวกันคืนยาหลายตัว): HN cleared after
 * every single-item commit, same as qty/reason/note, forcing a full retype for the second drug
 * even though it's the same patient. The cart flips that — HN is entered once per batch
 * (state.adjHn, unchanged field) and each add-to-cart tap only resets the per-drug fields
 * (medId/qty/reason/note), same "local until commit" shape as RecvItem above. commitReturnCart
 * (AppContext.tsx) still writes one full DrugReturnRecord per item — batching the DATA ENTRY,
 * never collapsing multiple drugs into a single less-detailed record. */
export interface ReturnCartItem {
  medId: string;
  medName: string;
  medCode: string;
  unit: string;
  qty: number;
  reason: string;
  note: string;
  // Captured at add-to-cart time (same vintage as medName/medCode/unit above), not re-read at
  // commit time — see writeReturnBatch's own doc comment (AppContext.tsx) for why: avoids both
  // the crash-on-deleted-med risk of a non-null-asserted client-cache lookup inside the
  // transaction AND the Firestore read-budget cost of a live trx.get() per cart line, the same
  // "no read needed" design this whole batch write was built around.
  category: string;
  unitPrice: number;
}

/** A receive submitted by a ผู้ช่วยเภสัชกร (tech) — doesn't touch stock until a pharmacist/
 * admin approves it. Lives in its own collection (not just an audit-log line) so there's
 * something structured enough to actually approve: the real medId/lot/exp/qty needed to
 * create the lot once approved, not just a human-readable note. */
export interface PendingReceive {
  id: string;
  recvNo: string;
  medId: string;
  name: string;
  unit: string;
  // Optional — see Lot.lotNo/exp's own doc comment (types.ts) for why.
  lotNo?: string | undefined;
  exp?: number | undefined;
  qty: number;
  requestedBy: string;
  requestedByUid: string;
  ts: number;
  status: 'pending' | 'approved' | 'rejected';
  resolvedBy?: string;
  resolvedTs?: number;
  rejectReason?: string;
}

export type Screen =
  | 'login' | 'home' | 'transfer' | 'refillsheet' | 'reqcount' | 'tconfirm' | 'done' | 'receive' | 'adjust' | 'returns'
  | 'report' | 'labels' | 'settings' | 'more' | 'count' | 'reconcile' | 'admin' | 'meds' | 'substockcard';

export type AdjType = 'adjust' | 'return' | 'damaged' | 'expired';
export type ReportTab = 'aging' | 'turn' | 'disc' | 'insights' | 'category' | 'exec' | 'results' | 'kpi' | 'usage' | 'stockasof' | 'returns' | 'rdash' | 'replenish' | 'refcheck' | 'parsim' | 'prices' | 'goodsin';

/** meta/settings.autoParLast */
export interface AutoParRun { at: number; changed: number; up: number; down: number; limited: number; /** set when the HOSxP figures were too incomplete to size anything from */ problem?: string }

/**
 * One durable record of a par change applied from suggestPar (applyOnePar/applyAllSuggested,
 * AppContext.tsx) — "ติดตามผลหลังปรับ par ว่านิ่งจริงไหม". `logAudit`'s 'par_updated' entries
 * already existed but are free-text notes, not structured per-med before/after numbers, so
 * there was no way to later ask "did THIS specific change actually calm down, or is this drug
 * still swinging?". Written once per med per apply — never updated/deleted, same append-only
 * shape as txs. See parAdjustmentOutcomes() (selectors.ts) for how this gets
 * turned into a "ยังผันผวนอยู่ / นิ่งดีแล้ว" verdict.
 */
export interface ParAdjustmentRecord {
  medId: string;
  medName: string; // snapshot at adjust time
  category: string; // categoryOf(m) snapshot at adjust time
  beforeFloor: number;
  beforeSub: number;
  afterFloor: number;
  afterSub: number;
  // The usage numbers suggestPar's recommendation was BASED ON — kept so a later reviewer can
  // see exactly what data justified this change, not just the before/after par numbers alone.
  used30AtAdjust: number;
  usedPrev30AtAdjust: number;
  adjustedAt: number; // ms epoch
  adjustedBy: string; // userName() at adjust time; AUTO_PAR_BY for the weekly automatic update
  /** shelf Min before / after — the weekly automatic update and "ใช้ค่าแนะนำทั้งหมด" */
  beforeMin?: number;
  afterMin?: number;
}

/**
 * One durable คืนยา (patient drug return) record — written by commitReturnCart's batch commit
 * (AppContext.tsx, see ReturnCartItem's own doc comment for the "ตะกร้าคืนยา" flow this is part
 * of), same "append-only side record next to the existing flat floor adjustment" shape as
 * ParAdjustmentRecord above. Real-world request: "อยากให้เพิ่มข้อมูล
 * ในการคืนยา เช่นวันที่ได้รับคืนยา...HN ผู้ป่วย รายการยา จำนวนยาที่คืน คำนวนราคายาให้อัตโนมัติ
 * กลุ่มยาที่คืนให้ดึงจากตัวยาอัตโนมัติ...สามารถดึงรายงานข้อมูลยาคืนได้ทุกช่วง" — a generic
 * `txs` row (type:'return') already recorded the stock movement itself but never captured HN,
 * a value, or a category, and had no dedicated date-range report. Qty here is always typed in
 * plain tablet counts (never box format) — most returns aren't by the box, so this one field
 * deliberately stays outside the box-primary entry convention the rest of the app now uses.
 */
export interface DrugReturnRecord {
  /** Firestore doc id — only present on records READ from `returns` (never written; firestore.rules hasOnly() forbids it). */
  id?: string;
  medId: string;
  medName: string; // snapshot at return time — survives a later rename/deactivation of the med
  medCode: string;
  unit: string;
  category: string; // categoryOf(m) snapshot at return time
  hn: string; // HN ผู้ป่วย
  qty: number;
  unitPrice: number; // m.price snapshot at return time
  value: number; // qty * unitPrice
  // Real-world request: "ดึงรายงานการคืนยายังไม่มีข้อมูลเหตุผลในการคืนยา" — AdjustScreen's own
  // return-reason picker (ปรับเปลี่ยนการรักษา/แพ้ยา/Non-compliance/ได้ยาเกิน/ไม่ประสงค์รับยา/
  // ยาตามอาการเหลือ/ยาโรคเรื้อรังเหลือเยอะ/อื่นๆ — see AdjustScreen.tsx's REASONS.return) was
  // always written to the generic txs audit log (Tx.reason), but this dedicated returns-report
  // record never carried its own copy — the one durable record the "รายงานคืนยา" tab/export
  // actually reads from had no way to show WHY each return happened at all.
  reason: string;
  note: string;
  date: string; // ISO YYYY-MM-DD, defaults to the entry date — for a `where('date', ...)` range query
  ts: number; // ms epoch
  by: string; // userName() at return time
}

/**
 * One day's automated KPI snapshot — written once/day by scripts/collect-daily-metrics.mjs
 * (a GitHub Actions cron job, same free-tier "GitHub Actions IS the server" pattern already
 * used by backup-firestore.mjs/notify-low-stock.mjs, see those files' own doc comments for
 * why this static site has no server of its own to run a schedule on). Doc id is the date
 * itself (YYYY-MM-DD, Asia/Bangkok) so a range query is just `where(documentId(), '>=', from)`.
 * Real-world request: track stock value/qty, dispensing rate, data accuracy, and staff
 * activity over any custom date range, not just "right now" — Firestore only ever holds
 * CURRENT meds/lots state, so a real trend needs each day's numbers captured as they were,
 * not re-derived from today's data. Never written by the client (firestore.rules denies client
 * writes to this collection outright) — only ever by the cron script's service-account
 * credentials, which bypass rules entirely.
 */
export interface DailyMetrics {
  date: string; // YYYY-MM-DD, also the doc id
  generatedAt: number;
  // ---- คงคลัง (end-of-day snapshot) ----
  activeMedCount: number;
  totalFloorQty: number;
  totalSubQty: number;
  totalStockValue: number;
  lowStockCount: number;
  urgentLowCount: number;
  nearExpiryValue: number;
  expiredValue: number;
  // ---- อัตราการจ่าย/เบิก (that day's transaction activity) ----
  receivedQty: number;
  receivedCount: number;
  transferredQty: number;
  dispensedQty: number;
  adjustQty: number;
  // Real-world request: "เก็บมูลค่าความเสียหาย/หมดอายุที่ตัดจริง" — NOT the same thing as
  // nearExpiryValue/expiredValue above, which are a CURRENT-INVENTORY-SNAPSHOT "value still
  // sitting at risk in the live lots collection right now" (read fresh off `meds`/`lots` at
  // script-run time, so re-running for an old backfill date is wrong — see the header comment
  // in collect-daily-metrics.mjs). These two are the opposite: a historical FLOW figure, valued
  // from THAT SPECIFIC DAY's damaged/expired-type txs (already folded into the combined
  // `adjustQty` headcount above with no บาท value and no split by type), so summing them across
  // a date range gives a real, backfill-safe "เสียไปจริงกี่บาทช่วงนี้" trend a report can chart —
  // something adjustQty's single mixed headcount could never answer on its own. Optional: any
  // dailyMetrics doc written before this field existed simply has none (treated as 0, never
  // backfilled — same "forward-only" rollout as stockoutMedIds below / every other field added
  // to this interface after go-live).
  damagedLossValue?: number;
  expiredLossValue?: number;
  txCount: number;
  // Real-world request: how long a เบิก (tech-submitted, needs pharm/admin approval — see
  // commitReceive's `!approve` branch) actually sat waiting before the stock it asked for was
  // created. Only ever real for that specific flow — a pharm/admin's own receive is approved
  // instantly (approve === true), so it never enters pendingReceives at all and has no wait to
  // measure. `receiveApprovedCount` is the sample size behind the average — 0 approvals that
  // day means `receiveLeadTimeAvgHours` is null (nothing to average), not a misleading 0.
  receiveLeadTimeAvgHours: number | null;
  receiveApprovedCount: number;
  // Current backlog (as of script run time, not "that day") — how many เบิก requests are still
  // sitting unapproved right now. Same "as of run time" caveat as the คงคลัง section above.
  receivePendingBacklog: number;
  // ---- ความแม่นยำข้อมูล ----
  parErrorCount: number;
  parReviewCount: number;
  countDiscrepancyCount: number;
  hosxpUnmatchedCount: number;
  reconciledToday: boolean;
  // ---- กิจกรรมผู้ใช้งาน ----
  activeUserCount: number;
  txByUser: Record<string, number>;
  // Real-world request: "อัตราขาดสต็อกจริง" — distinct from lowStockCount/urgentLowCount above
  // (which flag "below its own reorder point", a warning) — this counts a med whose shelf reads 0
  // while it's actually in real use (used30 > 0): the case that
  // means a patient could show up needing it and find none — when the number is right, see stockoutUnsure. `usedMedCount` is the denominator
  // (active meds with any real usage) so any date-range aggregation can recompute the true rate
  // (stockoutCount / usedMedCount) instead of averaging a stored percentage, which would be
  // wrong the moment the denominator itself changes day to day.
  stockoutCount: number;
  usedMedCount: number;
  /** Of stockoutCount: HOSxP has dispensed more than the shelf number had since the last count, so the 0 is a wrong record (a refill nobody entered) and not an empty
   * shelf. On 26 Dec 2026 that was 63 of 66, and the reports called all of them "out of stock". Forward-only, from 3.427. */
  stockoutUnsure?: number;
  /** Of usedMedCount: shelf number proved too low by HOSxP since the last count (shelfAccuracy). Forward-only, from 3.399. */
  shelfWrongCount?: number;
  // Real-world request: "เตือนเมื่อขาดสต็อกจริงซ้ำๆ" — stockoutCount above is just a same-day
  // headcount with no memory of WHICH drug or whether it keeps happening to the same one.
  // Added alongside it (collect-daily-metrics.mjs) so a client-side report can count how many
  // of the last N days a given medId shows up here — a drug appearing on several different
  // days' lists is a real recurring-shortage signal, not one unlucky day. Optional: any
  // dailyMetrics doc written before this field existed simply has none (treated as `[]`, never
  // backfilled — same "forward-only" rollout as every other field added to this interface after
  // go-live).
  stockoutMedIds?: string[];
  // Real-world request: "ความถี่การเติมหน้างานต่อยา (ไม่ใช่แค่ยอดรวม)" — transferredQty above is
  // one mixed-unit total across every drug refilled that day, so a drug refilled 5 times in small
  // amounts (a real signal that its floor par is set too low relative to how fast it's actually
  // used) looks identical to one refilled once in bulk. Counts transfer_to_floor EVENTS per
  // medId, not qty — same "client-side report sums this map across however many days it fetched"
  // shape as stockoutMedIds above (see frequentFloorRefills in selectors.ts). Optional: same
  // forward-only rollout as stockoutMedIds.
  floorRefillCounts?: Record<string, number>;
}
export type LabelType = 'med' | 'lot' | 'loc';

/** How a HOSxP file's drug name resolved against the formulary — see matchHosxpMed().
 * 'exact' commits freely; 'fuzzy' (substring match) needs an explicit human confirmation
 * before it's allowed to touch stock, since e.g. "Amoxicillin 250" can substring-match
 * "Amoxicillin 500"; 'ambiguous' (matched more than one drug) and 'none' never auto-commit. */
export type HosxpMatch =
  | { kind: 'exact'; medId: string }
  | { kind: 'fuzzy'; medId: string }
  | { kind: 'ambiguous'; candidateIds: string[] }
  | { kind: 'none' };

/** One calendar day (within fetchReconcileGaps' lookback window, see AppContext.tsx) where the
 * daily HOSxP reconcile looks incomplete — either the day has NO reconcile_hosxp tx at all
 * ('missing': the file was never attached that day), or it has some, but a drug that normally
 * moves every day (active && used30 > 0) got no deduction on it ('partial': the same "ยาหลุด"
 * risk ReconcileScreen's single-latest-day notDeductedLatestDay check already flags, just now
 * checked across the whole window instead of only the most recent reconciled day). */
export type ReconcileGapDay =
  | { dateIso: string; kind: 'missing' }
  | { dateIso: string; kind: 'partial'; missingMeds: Med[] };

/** Why a regularly-dispensed med got no deduction for a given calendar day — see
 * hosxpMissReasons() (selectors.ts) for the first three; 'unknown' means no persisted record
 * explains it (the run predates 'hosxp_day_report' logging, or the audit window rolled over). */
export type DayMissKind = 'zero_qty' | 'not_in_file' | 'ambiguous' | 'unknown';
export type ReconcileMonthStatus = 'attached' | 'partial' | 'missing' | 'weekend' | 'today' | 'future';
/** One calendar day on ReconcileScreen's month calendar. */
/** A HOSxP line that is not deducted: the drug is switched off, an admin said it is not tracked, it is not in the app, or a person skipped it. */
export interface HosxpLeftOut { name: string; qty: number; why: 'inactive' | 'ignored' | 'unregistered' | 'skipped' }

export interface ReconcileResult {
  at: number;
  from: string;
  to: string;
  fileName: string | null;
  /** Drugs whose forgotten refill was booked right before this deduction. */
  late?: number;
  applied: number;
  alreadyDone: number;
  zeroQty: number;
  skipped: string[];
  /** Every line of the file that took nothing off any shelf, and why — so the day can still be explained when somebody asks a week later. */
  leftOut?: HosxpLeftOut[];
  /** Amounts in the file: everything = what this and earlier runs deducted for these days + what was left out. */
  units?: { rows: number; file: number; cut: number; already: number; left: number };
  /** Drugs where the floor held LESS than the file reported — only the part that existed was deducted. */
  clamped: { name: string; reported: number; deducted: number; unit: string }[];
  /** One entry per real deduction — the data the "ย้อนการตัดยอด" button replays in reverse. */
  entries: { medId: string; name: string; txId: string; /** when the line was taken */ ts?: number; deducted: number; reported: number; unit: string; /** shelf counted after the covered days → left alone on purpose */ counted?: true; /** lots on the shelf this drug was drawn from: an undo puts them back, expiry warnings included */ lots?: { id: string; qty: number }[] }[];
  /** Another device deducted files sharing a day with this one at the same moment: those days came off the shelf twice (racedFiles). */
  raced?: { files: { from: string; to: string }[]; drugs: number };
  undone: boolean;
  /** Stopped before the end of the file: this many lines are still to be deducted. */
  todo?: { rows: number; units: number };
}

/** An admin's note that a working day WAS reconciled even though the history has no import under its date. Never changes stock or any statistic. */
export interface ReconcileAck { iso: string; by: string; ts: number; note: string }

export interface ReconcileMonthDay {
  dateIso: string;
  status: ReconcileMonthStatus;
  /** Set when this day is shown as attached only because an admin marked it (see ReconcileAck). */
  acknowledged?: ReconcileAck;
  /** How many distinct meds received a HOSxP deduction covering this day. */
  deductedCount: number;
  /** Regularly-dispensed meds with no deduction this day, each with the best-known reason. */
  missing: { med: Med; reason: DayMissKind }[];
  /** Raw HOSxP file names from the run covering this day that matched NO med in the app. */
  unmatchedNames: string[];
  /** what that day's file held and the app did not deduct (undefined for days reconciled before the app kept it) */
  leftOut?: HosxpLeftOut[] | undefined;
  /** Evidence on whether that day's file looked COMPLETE (set for attached/partial days only) — see
   * assessFileCompleteness() (selectors.ts). A HOSxP file lists only dispensed drugs, so "no row" can't
   * by itself tell "not dispensed" from "file incomplete"; this compares the day with its own usual pattern. */
  completeness?: FileCompleteness;
}

export interface FileCompleteness {
  /** 'complete' = looks like a normal full file; 'incomplete' = materially fewer drugs than usual / more absences than chance explains; 'unknown' = not enough baseline */
  verdict: 'complete' | 'incomplete' | 'unknown';
  /** median number of drugs deducted on recent comparable days (null = no baseline yet) */
  typicalDeducted: number | null;
  /** regular drugs expected to be legitimately absent on a normal day (sum of 1 − dispense frequency) */
  expectedAbsent: number;
  /** how many regular drugs actually had no deduction */
  actualAbsent: number;
}

/** One med whose `lastCountTs` and/or `lastSubCountTs` is present but not a real number — see
 * scanMedCountTsIssues' own doc comment (AppContext.tsx) for how this happens and why it
 * silently breaks every future floor/substock-count commit for that med specifically. */
export interface MedCountTsIssue {
  medId: MedId;
  medName: string;
  badLastCountTs: boolean;
  badLastSubCountTs: boolean;
}

export type AdminTab = 'users' | 'audit';
export type AuditFilter = 'all' | 'users' | 'stock';
/** 'auto' (nobody has chosen yet) shows what can be refilled now, or everything below Min when nothing can */
export type TransferFilter = 'auto' | 'ready' | 'low' | 'all' | 'had' | 'urgent' | 'fridge' | 'pregap' | 'held';

/** One category's latest requisition: which round, when printed, when handed over (see WhRequestDates), and how much of it has come. */
export interface WhRoundInfo {
  printedAt: number; printedBy: string; period: string; sheetId?: string | undefined;
  sentOn?: string | undefined; sentBy?: string | undefined; editedAt?: number | undefined; editedBy?: string | undefined;
  /** drugs asked for, delivered in full, delivered in part */
  asked: number; full: number; part: number;
  /** receipts from this moment on are the ones counted for it */ countsFrom: number;
}
/** How the list of what the warehouse owes is opened: the late ones, typing from paper, or one category of the requisition. */
export type TrackerStart = 'overdue' | 'paper' | `cat:${string}`;

export interface AppState {
  meds: Med[];
  lots: Lot[];
  floorLots: FloorLot[];
  txs: Tx[];
  users: User[];
  authLog: AuditEntry[];
  dbReady: boolean; // false until the first Firestore snapshot for meds arrives
  /** False until the substock lots have arrived too. The two lists come separately; shown in between, every drug read "substock 0" and asked for a full refill. */
  lotsReady: boolean;

  authStatus: AuthStatus;
  authMode: AuthMode;
  myUid: string | null;
  authUsername: string;
  authPassword: string;
  authName: string;
  authDept: string;
  authError: string | null;
  authBusy: boolean;
  authRemember: boolean;

  screen: Screen;
  // Real back-navigation history, not just a single "came from" pointer — see go()/back() in
  // AppContext.tsx. A single prevScreen field (the old design) only ever remembers one level,
  // so a two-deep chain (More → ตั้งค่า → จัดการรายการยา) had no correct "back" target once you
  // left the immediately-previous screen: pressing back from จัดการรายการยา landed back on
  // ตั้งค่า correctly, but pressing back again from there had already lost where *it* came
  // from and fell back to a hardcoded 'more', which happened to be right only by coincidence
  // for screens that are always opened from the More menu, and wrong for anything opened from
  // elsewhere (Home's "ตัดออก" button into ปรับยอด, Done's "ดูบัตรสต็อก" into บัตรสต็อก substock).
  navStack: Screen[];
  role: Role | null;
  online: boolean;
  /** True for a beat right after coming back online, while queued offline writes are still
   * being flushed to Firestore — see AppContext.tsx's network-status effect. Lets the offline
   * banner say "กำลังซิงค์..." instead of just flipping silently back to "ออนไลน์" with no
   * signal that it's actually safe to close the app now. */
  syncing: boolean;
  device: 'phone' | 'tablet';
  pending: number;

  cart: Record<string, number>;
  search: string;
  filter: TransferFilter;
  wardFilter: 'all' | Ward;

  recvNo: string;
  recvSearch: string;
  recvMed: string | null;
  recvLot: string;
  recvExp: string;
  recvQty: string;
  /** the kind of receipt of the typed lines; null until somebody has chosen */ recvKind: RecvKind | null; recvLender: string;
  recvItems: RecvItem[];
  /** open advances, null until first read */
  advances: Advance[] | null;
  pendingReceives: PendingReceive[];

  adjType: AdjType | null;
  adjSearch: string;
  adjMed: string | null;
  adjQty: string;
  adjReason: string;
  adjNote: string;
  adjHn: string; // HN ผู้ป่วย — only used/shown when adjType === 'return', see DrugReturnRecord
  returnCart: ReturnCartItem[]; // see ReturnCartItem's own doc comment
  /** Index in returnCart of the line currently loaded back into the entry form for editing (null = not editing). Not persisted. */
  returnCartEdit: number | null;
  /** The คืนยา cart came back from a crash/reload. HN is deliberately never saved on the device (patient PII), so before saving
   * such a cart the user must confirm the HN now typed is really that cart's patient. */
  returnCartRestored: boolean;
  /** Today's `returns` rows (incl. reversal rows) — loaded when the คืนยา panel opens and after each save/cancel; drives the duplicate warning and the cancel list. */
  todayReturns: DrugReturnRecord[];
  /** The return just saved (for the คืนยา screen's "saved" card + "คืนยาเพิ่มของ HN เดิม"); local UI only, never persisted. */
  lastReturnSaved: { ts: number; hn: string; items: number; value: number; names: string[] } | null;
  /** medId → the latest printed central-warehouse requisition line with qty > 0 (when, how many asked, how many received since) from the 4 `whRequestRounds` docs. Read lazily by
   * refreshWhRequested() on Home/Receive; empty until then. Used so "below Min" does not shout 🚨 for a drug already requested and awaited. */
  whRequested: Record<string, { printedAt: number; sentOn?: string | undefined; qty: number; received: number }>;
  whRequestedFetchedAt: number | null;
  /** newest printedAt across the 4 requisition-round docs (null = never printed / not loaded) — unlike whRequested it also counts a sheet where every qty was 0 */
  whRoundPrintedAt: number | null;
  /** the latest sheet of each requisition category (whRequestRounds/{category}), called-off ones left out — a round counts as done only when every category has one */
  whRounds: Partial<Record<string, WhRoundInfo>>;
  /** Measured delivery lead time of the warehouse (handed over → first receipt), from the 4 round docs; null until a round has been received. */
  whLeadStats: { n: number; avg: number; p90: number; max: number } | null;
  /** newest reconcile_hosxp coveredTo read straight from Firestore when the live 300-row txs window no longer contains one (null = not fetched yet / none found) */
  lastReconcileFetched: { coveredTo: string | null; uncertain: boolean } | null;
  /** the days covered by the HOSxP files of the last three weeks (see fetchCoveredSpans); null = not read yet */
  hosxpSpans: { from: string; to: string }[] | null;

  reportTab: ReportTab;
  labelType: LabelType;
  // Which shelf-code namespace the "ฉลากชั้นวาง" tab is printing/previewing — floor (LOCS,
  // the original), substock (SUB_LOCS, its own separate room/grid — see Med.binSub), or
  // fridge (FRIDGE_LOCS — the pharmacy's own cold-chain storage, see data/locations.ts). Kept
  // as state (not a local component var) because printLabels() in AppContext.tsx needs it
  // too, same reason labelType itself is state and not local to LabelsScreen.
  locScope: 'floor' | 'sub' | 'fridge';
  // Which physical shelf side the "ฉลากตัวยา" tab prints — 'all' (the original: a shared med
  // prints BOTH its OPD and IPD shelf-strip labels in the same batch) or scoped to just one
  // ward's labels. Real need: someone restocking only the OPD shelf run shouldn't have to sort
  // a mixed OPD+IPD sticker sheet by hand first. Kept as state for the same reason locScope is
  // — printLabels() in AppContext.tsx needs it too.
  labelWardScope: 'all' | Ward;
  // Which meds are checked in the label picker (see LabelsScreen.tsx) — a Record, not a Set,
  // to match every other multi-select flag map in this state (hadOk, countInputs, ...), all
  // chosen for the same reason: it patches/spreads cleanly through the plain-object state
  // updates this app uses everywhere, where a Set would need its own clone-on-write handling.
  // EMPTY means "nothing hand-picked" — printLabels()/the on-screen preview both read that as
  // "print/preview everything active", not "print nothing", so leaving this alone never
  // silently narrows what a fresh visit to the screen prints.
  labelSelected: Record<string, boolean>;

  qrOpen: boolean;
  qrManualOpen: boolean;
  qrCode: string;
  qrManualReason: string;
  qrPurpose: string | null;
  /** Set right after a successful เติมหน้างาน (transfer) scan — the camera closes and
   * ScanConfirmSheet shows this one med's cart quantity for explicit review/confirm before
   * either scanning the next item or returning to the list. Real-world request: the previous
   * "camera stays open, silently keeps adding" flow left genuine doubt about whether an item
   * had actually been added, and what quantity landed — see qrDecodedImpl's transfer branch. */
  scanConfirmMedId: string | null;
  /** The drug whose "ดูข้อมูลยา" sheet (DrugLookupSheet) is open — set by scanning a med/lot QR from the header ▣ or by tapping a result of the Home search. */
  lookupMedId: string | null;
  /** scanned on "ลงตามใบ": the line to open. A shelf may hold several drugs */
  sheetScan: { ids: string[]; at: number } | null;
  hadOk: Record<string, boolean>;

  doneKind: 'transfer' | 'receive' | 'recvPending' | null;
  // medId is optional — a done row always has one going forward, but keeping it optional
  // avoids a false sense that every historical code path is guaranteed to set it.
  /** `still`: written down without changing the balance (goods received ahead of their slip, goods already counted). */
  doneRows: { name: string; sub: string; qty: string; medId?: MedId; still?: boolean }[];
  /** which receipt was saved and how many lines it had */
  doneNote: string;
  /** The last drug refilled on its own (from its card or after a scan): the refill page says what became of it. */
  lastRefill: { id: MedId; qty: number; at: number } | null;
  /** a receipt (or its cancellation) being saved: how many lines have landed */
  recvProgress: { done: number; total: number; undo?: boolean } | null;
  toast: string | null;

  countInputs: Record<string, string>;
  // Substock's counterpart to countInputs — kept as a separate map (not a `loc` flag reusing
  // the same one) so switching the count screen's location toggle back and forth never loses
  // whichever set of numbers someone already typed for the other location.
  subCountInputs: Record<string, string>;
  hosxpText: string;
  /** `prevMatch` is set when a pharmacist manually mapped the row — the original match, so it can be undone. */
  hosxpRows: { name: string; qty: number; match: HosxpMatch; prevMatch?: HosxpMatch }[] | null;
  /** The pharmacist explicitly confirmed the covered date range when the file's own date could not be verified. */
  hosxpDateConfirmed: boolean;
  hosxpConfirmFuzzy: boolean;
  // Real-world explanation: "เช้าวันจันทร์จะตัดยอดหน้างานโดยแนบไฟล์ ของวันศุกร์ เสาร์และอาทิตย์ เป็น
  // จำนวน 3 วัน" (บางครั้งมากกว่า 3 วัน ถ้าวันศุกร์ตรงกับวันหยุดนักขัตฤกษ์ด้วย) — a single boolean
  // "this covers only 1 day" checkbox (the old hosxpConfirmSingleDay) was factually wrong every
  // Monday, forcing the admin to either lie to proceed or never legitimately confirm. Replaced
  // with the real date range the file covers (ISO, YYYY-MM-DD) — both default to yesterday for
  // the common single-day case (see processHosxp/processHosxpFile in AppContext.tsx), widened
  // backward by the admin for a catch-up. commitReconcile() writes this same range onto every
  // reconcile_hosxp tx row it creates (Tx.coveredFrom/coveredTo) so downstream per-day analysis
  // (analyzeWeekdayUsage, fetchReconcileGaps, scripts/recompute-usage-stats.mjs) can correctly
  // spread a multi-day batch's total back across the real days it represents, instead of
  // attributing all of it to the one day the admin happened to click the button.
  hosxpCoveredFrom: string;
  hosxpCoveredTo: string;
  // Real-world request: "แนบไฟล์ไปแล้ว ยืนยันตัดจ่าย แต่เหมือนมีข้อผิดพลาด...ถ้ายาถูกตัดไปแล้ว มียา
  // บางตัวที่ยังไม่ถูกตัด แล้วแนบไฟล์เพื่อตัดอีกครั้ง แล้วยาที่ถูกตัดไปแล้ว จะถูกตัดซ้ำมั้ย" — a real,
  // confirmed gap: commitReconcile() (AppContext.tsx) processes hosxpRows sequentially, one
  // Firestore transaction per row; a failure partway through (a timeout, permission-denied on
  // one specific row) leaves every EARLIER row already deducted for real, but hosxpRows itself
  // was never updated to reflect that — clicking the same "ตัดยอดหน้างานตามไฟล์นี้" button again
  // to retry used to re-run EVERY row from the top, double-deducting every row that had already
  // succeeded. Tracks which row INDEXES of the CURRENT hosxpRows batch have already been
  // committed for real, by position — not by medId, since one HOSxP file can legitimately carry
  // two separate rows for the same drug (two package-size lines) that both still need their own
  // deduction even after the first one succeeds. commitReconcile() skips (without re-deducting)
  // any index already in this list on a retry, and ReconcileScreen shows exactly which rows are
  // done vs still pending so there's never any doubt about what was actually deducted. Reset to
  // [] whenever hosxpRows is freshly (re)loaded via processHosxp/processHosxpFile — a genuinely
  // NEW file/paste always starts clean — and persisted alongside hosxpRows itself so this survives
  // a tab crash/reload mid-retry, not just an in-memory retry in the same session.
  hosxpAppliedRowIndexes: number[];
  /** Fixed when the file is attached: line n of it is booked under the transaction id <key>r<n>, so a line sent twice is still booked once. */
  hosxpKey: string | null;
  /** the connection dropped while something is being saved; it goes on by itself when the signal is back */
  netWait: number;
  /** What the currently-loaded HOSxP FILE says about itself — used to verify it is the right
   * day's file before it deducts stock (commitReconcile's pre-commit confirm + ReconcileScreen's
   * verification card). null when the rows came from somewhere with no file (the legacy paste
   * path) or nothing is loaded. `dateRange` is read from the report's own title rows (null when
   * the file states no date); `fingerprint` (row count : total qty : first name) lets a re-attach
   * of the SAME file be recognised against earlier runs' 'hosxp_day_report' audit entries. */
  /** Live progress of a running commitReconcile (rows handled / total) — drives the progress bar. */
  reconcileProgress: { done: number; total: number } | null;
  /** What the LAST commitReconcile actually did — kept on screen (not a vanishing toast) until dismissed or a new file loads. */
  reconcileResult: ReconcileResult | null;
  hosxpFileInfo: { name: string; rowCount: number; totalQty: number; dateRange: { from: string; to: string } | null; /** the days the file's NAME states */ nameRange?: { from: string; to: string } | null; printedOn?: string | null; zeroRows?: number; sheetsRead?: number; sheetsIgnored?: number; repeatedHeaders?: number; totalsIgnored?: number; fractional?: { name: string; qty: number }[]; fingerprint: string; /** lines with a drug or an amount that could not be read, as printed */ unread?: string[]; /** the file's own "รวม" rows against what was read */ totals?: { ok: number; wrong: { stated: number; read: number } | null }; /** gaps in the file's "No." column */ missingNos?: number[] } | null;

  /** Attached files waiting their turn (several days or several slips picked at once). In memory only: a File cannot be stored. */
  attachQueue: { door: 'hosxp' | 'slip'; file: File }[];
  /** what is being looked at right now: 'sort' = which screen does it belong to, 'hosxp' = being read */
  attachBusy: 'sort' | 'hosxp' | null;
  /** files that could not be used, with the reason; stays until acknowledged */
  attachNotes: { name: string; why: string }[];

  medsFocusId: MedId | null;
  substockFocusId: MedId | null;
  /** set by goCountFor(): the count screen opens on the floor tab filtered to this one med (then clears it) */
  countFocusId: MedId | null;
  /** which list หน้านับสต็อก opens on when reached from a summary row on หน้าหลัก; cleared on arrival */
  countStartScope: 'first' | 'zero' | null;
  recvTrackerStart: TrackerStart | null;
  /** "ใบตรวจนับก่อนเบิก": the category on the page */
  reqCountCat: import('./data/reqCategories').ReqCategory;
  reqCountMed: MedId | null;
  /** รับเข้า holds two jobs: goods coming in, and asking the central warehouse for more */
  recvTab: 'in' | 'wait' | 'order';
  /** which tab goCountFor() opens: the shelf (floor) or the substock room */
  countFocusLoc: 'floor' | 'sub';

  adminTab: AdminTab;
  auditFilter: AuditFilter;
  historyFrom: string;
  historyTo: string;
  // loc is optional (absent on every audit-log-only row, which never had one) — present only
  // on tx rows, and only there to tell a floor count apart from a substock count (both log
  // type:'count' — see commitCount vs commitSubCount in AppContext.tsx) since they'd otherwise
  // render under the identical audit-log label despite being two different screens/meanings.
  historyResults: { type: string; by: string; ts: number; note: string; loc?: string }[] | null;
  historyLoading: boolean;
  // Bug fix: AdminScreen's persistent "showing only 300" note used to infer truncation purely
  // from `filtered.length === 300` — but that's the count AFTER auditFilter narrows the type,
  // while searchHistory's own 1500-record cap (see AppContext.tsx) applies BEFORE that filter.
  // A search that hit the 1500 cap could easily filter down to under 300 of one type, silently
  // showing no truncation warning at all even though up to 500 more of that exact type might be
  // sitting past the cutoff. Tracked here, set once per search, independent of any filter.
  historyTruncated: boolean;

  expiryWarnDays: number;
  parFloorCoverDays: number;
  parSubCoverDays: number;
  // Real-world request: "ถ้า login นานทิ้งไว้ จะไม่ logout ออกให้อัตโนมัติเลย ซึ่งอันตรายสำหรับ
  // ข้อมูลยา" — minutes of no activity (no click/tap/key/scroll) before logout() fires
  // automatically. Shared hospital-wide setting like expiryWarnDays above (meta/settings), not
  // per-device — see updateGlobalSettings/idleWarnVisible below and the idle-tracking effect in
  // AppContext.tsx.
  idleLogoutMinutes: number;
  // Real-world request: "ยา HAD ไม่ต้องยืนยันสแกนก่อนครับ ตอนนี้ป้ายชั้นวางยายังไม่ได้ทำ" — whether
  // TConfirmScreen's high-alert QR re-scan step is required before confirming a floor-fill
  // transfer. Shared hospital-wide setting like expiryWarnDays above (meta/settings) — see
  // updateGlobalSettings/SettingsScreen.tsx.
  requireHadScan: boolean;
  // Which drug categories the scheduled LINE stock alert (scripts/notify-low-stock.mjs) covers — Med.reqCategory ids plus 'none' (no category set).
  // null = every category. Shared hospital-wide setting (meta/settings), edited by an admin in หน้าตั้งค่า.
  lineNotifyCategories: string[] | null;
  // HOSxP file names the admin marked "ไม่ตามสต็อก — ข้ามทุกวัน" (normalised keys, meta/settings.hosxpIgnoredNames). Only consulted for
  // rows that match NO med, so it can never hide a drug the app does track.
  hosxpIgnoredNames: string[];
  /** names printed under the signature lines of the requisition (meta/settings.reqSigners) */
  reqSigners: import('./data/reqCategories').ReqSigners;
  /** Days an admin marked "ตัดยอดไปแล้ว" although no import is recorded under that date (e.g. a long-holiday file saved under a wrong date). Display only — meta/settings.reconcileAcks. */
  reconcileAcks: ReconcileAck[];
  // When used30/usedPrev30 (the par-suggestion inputs) were last recomputed from real HOSxP
  // dispensing history — by recomputeUsageStats() (this app) or the scheduled
  // scripts/recompute-usage-stats.mjs job, whichever ran last. null means neither has ever run.
  // SettingsScreen uses this to warn when the numbers behind every par suggestion are stale.
  usageStatsRecomputedAt: number | null;
  /** The weekly automatic Min/Max/par update (utils/autoPar.ts, run by scripts/recompute-usage-stats.mjs) — meta/settings.autoPar, on unless switched off. */
  autoPar: boolean;
  /** What its last run did, or why it held back. null = has not run yet. */
  autoParLast: AutoParRun | null;
  /** How the nightly Min/Max model did on the last weeks (meta/settings.parModel). */
  parModel: ParModelInfo | null;
  // Real-world request (follow-up): "ให้จำนวนยาที่เบิกจากคลังมีจำนวนตามความเหมาะสม...ไม่น้อยเกินไป"
  // — parSubCoverDays above is a number an admin types once and rarely revisits; if the REAL
  // central-warehouse requisition lead time runs longer than that (staffing changes, a busier
  // season), every substock par suggestPar() sizes off it quietly undersizes against reality
  // until someone happens to notice and retype the setting. This is the real observed lead time —
  // a weighted average of `DailyMetrics.receiveLeadTimeAvgHours` (÷24, rounded up to whole days)
  // over the SAME bounded last-30-real-days `dailyMetrics` window Med.recentStockoutDays30's own
  // doc comment describes (one query, two derived outputs), written ONLY by
  // scripts/recompute-usage-stats.mjs. effectiveSubCoverDays() (selectors.ts) takes whichever of this or the admin's
  // own typed parSubCoverDays is HIGHER wherever suggestPar() gets called — never silently lets
  // the admin's possibly-stale number undersize against a real, currently-measured lead time, but
  // never overrides it either when the admin's own number is already the more conservative one.
  // null — unset until the first run after this field shipped, or whenever there's no real
  // receiveApprovedCount sample in the window to average (a new/quiet install); either case falls
  // back to parSubCoverDays alone, unchanged from before this field existed. Not optional (unlike
  // most Med fields like this) — same "always present, null means not yet computed" shape
  // usageStatsRecomputedAt right above already uses for this exact state slice.
  effectiveLeadTimeDays: number | null;

  // In-app replacement for window.confirm() — see confirmAsync()/ConfirmDialog.tsx. The
  // browser's native confirm() is unreliable inside some Android WebView/PWA/in-app-browser
  // contexts (it can silently return false, or never show anything, without the person ever
  // seeing a dialog) — which reads as "I tapped the button and nothing happened" exactly like
  // reported for "ใช้ยาทั้งหมดร่วมกันทั้ง OPD/IPD เลย". A real rendered dialog can't silently
  // no-op that way.
  confirmDialog: { message: string; /** answers to choose from instead of "ยืนยัน" */ options?: string[] | undefined; /** the entry itself, read back before it is saved */ review?: SaveReview | undefined } | null;
  // Same reasoning, for window.prompt() — see promptAsync()/PromptDialog.tsx. Used where a
  // short free-text reason is required alongside a yes/no (e.g. "เหตุผลที่ปฏิเสธ" ใบเบิก).
  promptDialog: { message: string } | null;

  // True once a new deployed version's service worker is downloaded and waiting — see
  // UpdateBanner.tsx/applyUpdate() in AppContext.tsx. registerType is 'prompt' (not
  // 'autoUpdate') specifically so this never reloads the page on its own mid-task; it just
  // shows a dismissible banner and updates only when someone taps it.
  updateAvailable: boolean;

  // Real-world request: "อยากให้มีปุ่มที่ใช้สำหรับการตรวจหาว่ามีเวอร์ชั่นล่าสุดหรือยัง ดีกว่ามานั่งรอ"
  // — true only while a manual "ตรวจสอบเวอร์ชันล่าสุด" tap (MoreScreen.tsx/checkForUpdateNow() in
  // AppContext.tsx) is in flight, purely to show a spinner/disable the button against a double
  // tap. Unrelated to updateAvailable above, which is the real signal that a new build is ready.
  checkingUpdate: boolean;

  // True for exactly the last minute before an auto-logout from inactivity actually fires —
  // see IdleLogoutWarning.tsx/dismissIdleWarning() in AppContext.tsx. Never set directly to
  // false by the idle-check itself without the person acting; tapping "ยังอยู่" (or any ordinary
  // activity — click/key/scroll) clears it and restarts the idle clock from zero.
  idleWarnVisible: boolean;

  // Real-world request: "ลดการอ่านข้อมูลตอนที่ยังไม่ได้ใช้งานแอพ" — true while the device is signed
  // in but genuinely not being looked at right now (tab backgrounded/hidden, or left open on
  // screen with no real interaction for a few minutes — see the dataSyncPaused effect in
  // AppContext.tsx). The live-data effect (meds/lots/floorLots/txs/pendingReceives/settings/
  // users) tears its onSnapshot listeners down while this is true and re-subscribes the instant
  // it flips back — every OTHER device's write pushed to a listener bills a Firestore read, and
  // nobody benefits from those reads while this device isn't actually displaying them. Distinct
  // from (and always flips back to false well before) idleWarnVisible/the eventual full
  // idleLogoutMinutes auto-logout above — this never signs anyone out, it only pauses sync.
  dataSyncPaused: boolean;

  // Reactive mirror of guardOnce()'s internal busy-key tracking (AppContext.tsx) — guardOnce
  // itself already prevents a double-tap from running the same commit action twice, but
  // nothing made that busy state visible on screen, so a real Firestore round trip (a slow
  // ward wifi connection, not hypothetical) left a commit button looking completely inert
  // with no spinner/disabled state — exactly the "did my tap even register?" confusion this
  // was built to remove. Keyed the same as guardOnce's key (plus ':<firstArg>' for per-item
  // actions like scrapLot/commitCount, one busy flag per lot/med rather than one for the
  // whole screen).
  busy: Record<string, boolean>;
}
