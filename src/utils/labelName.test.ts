import { describe, it, expect } from 'vitest';
import { shortLabelName, titleSizeStep, splitTitleForDisplay } from './labelName';

describe('shortLabelName', () => {
  it('trims a trailing English packaging word', () => {
    expect(shortLabelName('Adenosine 3 mg/ml Vial')).toBe('Adenosine 3 mg/ml');
    expect(shortLabelName('Furosemide 20 mg Amphule')).toBe('Furosemide 20 mg');
  });

  it('trims a trailing parenthetical packaging note', () => {
    expect(shortLabelName('Salbutamol 100 mcg (2 mL.)')).toBe('Salbutamol 100 mcg');
  });

  it('trims both a parenthetical note AND a bare packaging word, either order, in one pass', () => {
    // The exact case this function's own doc comment calls out: "... Amphule (2 mL.)"
    expect(shortLabelName('Adrenaline 1 mg/ml Amphule (1 mL.)')).toBe('Adrenaline 1 mg/ml');
  });

  it('trims a trailing Thai packaging word (and the punctuation left dangling after it)', () => {
    expect(shortLabelName('พาราเซตามอล 500 มก. ซอง')).toBe('พาราเซตามอล 500 มก');
  });

  it('trims trailing punctuation left over after stripping packaging', () => {
    expect(shortLabelName('Diazepam 5 mg. Tube.')).not.toMatch(/[.,;:\-–]\s*$/);
  });

  it('falls back to the original name rather than returning a near-empty string', () => {
    // A name that's nothly packaging words once trimmed would otherwise collapse to
    // something too short to be a useful label — original wins in that case.
    expect(shortLabelName('Vial')).toBe('Vial');
  });

  it('never touches a name that has no packaging detail to trim', () => {
    expect(shortLabelName('Amoxicillin 500 mg')).toBe('Amoxicillin 500 mg');
  });

  it('is safe on empty/whitespace-only input', () => {
    expect(shortLabelName('')).toBe('');
    expect(shortLabelName('   ')).toBe('');
  });
});

describe('shortLabelName — noise-word/paren stripping (name+strength only)', () => {
  it('strips a dosage-form word from the MIDDLE of the name, not just the end', () => {
    // "Amiodarone injection 150 mg/3ml" — the old trailing-only stripping never touched this.
    expect(shortLabelName('Amiodarone injection 150 mg/3ml')).toBe('Amiodarone 150 mg/3ml');
    expect(shortLabelName('KCl injection 20 mEq')).toBe('KCl 20 mEq');
  });

  it('strips this hospital\'s own "PL" formulary-list marker and the dangling dash it leaves', () => {
    // Real formulary pattern: "<name> - PL <strength>" — a HIGH ALERT drug in this exact shape
    // prompted the request ("MORPHINE - PL 10 mg./ml" reads far worse than "MORPHINE 10 mg./ml").
    expect(shortLabelName('MORPHINE - PL 10 mg./ml')).toBe('MORPHINE 10 mg./ml');
    // Real printed-label report: the leading "25 mg" here is a duplicate of the trailing one —
    // see LEADING_DOSE_DUP's doc comment — so both the PL marker AND the leading dose go, only
    // the canonical trailing strength survives.
    expect(shortLabelName('25 mg CARVEDILOL - PL 25 mg. เม็ด')).toBe('CARVEDILOL 25 mg');
  });

  it('strips a non-trailing parenthetical (brand name), not just a trailing one', () => {
    // "(Levophed)" sits in the middle, followed by the strength — the trailing-only regex
    // this used to have never reached it.
    expect(shortLabelName('Norepinephrine (Levophed) 1 mg./ml')).toBe('Norepinephrine 1 mg./ml');
  });

  it('strips a Thai dosage-form/unit word from the middle', () => {
    expect(shortLabelName('WARFARIN (สีชมพู) 5 mg. เม็ด')).toBe('WARFARIN 5 mg');
  });

  it('never mangles a word that only superficially contains a noise word', () => {
    // \b-anchored — "cap" must never match inside "Captopril", "sol" never inside a name
    // that merely contains those letters in sequence without being its own word.
    expect(shortLabelName('Captopril 25 mg')).toBe('Captopril 25 mg');
    expect(shortLabelName('Co-trimoxazole 480 mg')).toBe('Co-trimoxazole 480 mg');
  });

  it('leaves a name with nothing to strip untouched', () => {
    expect(shortLabelName('Amoxicillin 500 mg')).toBe('Amoxicillin 500 mg');
  });

  it('never drops a strength that is written only inside parentheses', () => {
    // Bug fix: the normal pass deletes parentheses wholesale, so a name whose strength is
    // written ONLY inside them ("Aspirin (81 mg)") used to come out as bare "Aspirin" — the
    // dose silently missing from the printed shelf label. The fallback unwraps parens (keeps
    // the text, drops just the brackets) instead of deleting them whenever that would happen.
    expect(shortLabelName('Aspirin (81 mg)')).toBe('Aspirin 81 mg');
    expect(shortLabelName('Some Drug (250 mcg) Vial')).toBe('Some Drug 250 mcg');
  });

  it('still deletes a purely-noise parenthetical (brand name/packaging note) outright', () => {
    // Confirms the fallback path above is NOT taken when the strength already survives outside
    // the parens — these must keep behaving exactly as before.
    expect(shortLabelName('Norepinephrine (Levophed) 1 mg./ml')).toBe('Norepinephrine 1 mg./ml');
    expect(shortLabelName('FUROSEMIDE (Lasix) 20 mg')).toBe('FUROSEMIDE 20 mg');
  });

  it('strips this formulary\'s own bare "ตรา..." (brand) marker — real herbal-formulary names, no parens involved', () => {
    // Real med_list.csv entries: a manufacturer brand marker glued straight onto the name with
    // no parens, either space-separated or, in some rows, run together with no space at all.
    expect(shortLabelName('ประสะจันทน์แดง ตราธนัทเฮิร์บ 500mg. แคปซูล')).toBe('ประสะจันทน์แดง 500mg');
    expect(shortLabelName('ยาบำรุงโลหิตตราธงทอง 500 mg. แค็บซูล')).toBe('ยาบำรุงโลหิต 500 mg');
  });

  it('strips packaging/program-drug words missing from the original list (found in real formulary data)', () => {
    expect(shortLabelName('น้ำมันกัญชา 2 mg. หยด')).toBe('น้ำมันกัญชา 2 mg');
    expect(shortLabelName('ยาเขียวหอม 25 g. กระปุก')).toBe('ยาเขียวหอม 25 g');
    // "ยาโครงการ"/"ยาสนับสนุน" (special-program drug markers) appear bare in real data, not
    // always wrapped in parens the way "PL" is — the paren-only strip alone would miss these.
    expect(shortLabelName('TLD ยาโครงการ 50 mg')).toBe('TLD 50 mg');
    expect(shortLabelName('Folic acid ยาสนับสนุน 400 mcg')).toBe('Folic acid 400 mcg');
  });

  it('collapses a strength typed twice in a row (found in real formulary data, printed as-is on shelf labels)', () => {
    expect(shortLabelName('Manidipine 20 mg 20 mg. เม็ด')).toBe('Manidipine 20 mg');
    expect(shortLabelName('Clonazepam 2 mg 2 mg. เม็ด')).toBe('Clonazepam 2 mg');
    expect(shortLabelName('Depakine 200 mg 200 mg. เม็ด')).toBe('Depakine 200 mg');
    expect(shortLabelName('Utrogestan 100 mg 100 mg เม็ด')).toBe('Utrogestan 100 mg');
    expect(shortLabelName('Clotrimazole VAGINAL 500 mg 500 mg เม็ด (VG)')).toBe('Clotrimazole VAGINAL 500 mg');
    // A non-adjacent repeat where the FIRST occurrence isn't a leading prefix (something real
    // sits before it) is a different case — see LEADING_DOSE_DUP below for the one that is.
  });

  it('strips a dose duplicated as a leading prefix, not just an adjacent repeat (found in real formulary data, printed as-is on shelf labels)', () => {
    // Real printed-label report, distinct from the adjacent-repeat case above: the SAME dose is
    // typed once glued to the front of the name (before the generic name even starts) and once
    // in its normal trailing position, with the generic name — and sometimes a "PL" list-code or
    // a parenthetical brand name too — sitting in between. DOSE_DUP (adjacent-only, above) can't
    // reach these; only a leading occurrence that repeats later is safe to strip on its own.
    expect(shortLabelName('25 mg CARVEDILOL - PL 25 mg. เม็ด')).toBe('CARVEDILOL 25 mg');
    expect(shortLabelName('10 mg. AMLODIPINE 10 mg. เม็ด')).toBe('AMLODIPINE 10 mg');
    // Real row has a stray double space between the leading number and unit ("40  mg") that
    // isn't repeated verbatim in the trailing "40 mg." — must still match.
    expect(shortLabelName('40  mg PROPRANOLOL - PL 40 mg. เม็ด')).toBe('PROPRANOLOL 40 mg');
    expect(shortLabelName('500 mg. FUROSEMIDE tab (Lasix) - PL 500 mg. เม็ด')).toBe('FUROSEMIDE 500 mg');
    // A leading dose with no later repeat is a different case (nothing to prove it's a
    // duplicate rather than a genuinely unusual name) — must NOT be touched.
    expect(shortLabelName('25 mg CARVEDILOL only once')).toBe('25 mg CARVEDILOL only once');
  });
});

describe('splitTitleForDisplay', () => {
  it('splits at the first digit — name before, dose (never to be truncated) after', () => {
    expect(splitTitleForDisplay('Amoxicillin 500 mg')).toEqual({ name: 'Amoxicillin', dose: '500 mg' });
  });

  it('keeps a long generic name\'s own abbreviation prefix intact ahead of the dose', () => {
    // Real formulary case: the redundant spelled-out name is what should get ellipsis-
    // truncated if it doesn't fit — the leading abbreviation and the full dose never should.
    expect(splitTitleForDisplay('ERIG-Rabies Immunoglobulin 400U/2ml 400 U/2ml'))
      .toEqual({ name: 'ERIG-Rabies Immunoglobulin', dose: '400U/2ml 400 U/2ml' });
    expect(splitTitleForDisplay('DMPA-MEDROXYPROGESTERONE ACETATE 150 mg'))
      .toEqual({ name: 'DMPA-MEDROXYPROGESTERONE ACETATE', dose: '150 mg' });
  });

  it('returns an empty dose (name = whole title) when there is no digit anywhere', () => {
    expect(splitTitleForDisplay('Some Drug No Strength Listed')).toEqual({ name: 'Some Drug No Strength Listed', dose: '' });
  });

  it('never drops any part of the dose — round-trips back to the original title', () => {
    const title = 'HBIG-Hepatitis B Immune Globulin 100 u./0.5ml';
    const { name, dose } = splitTitleForDisplay(title);
    expect((name + ' ' + dose).replace(/\s+/g, ' ').trim()).toBe(title);
  });
});

describe('titleSizeStep', () => {
  it('picks a larger step (smaller text) as the name gets longer', () => {
    const steps = [
      titleSizeStep('Short'),
      titleSizeStep('A Medium Length Name'),
      titleSizeStep('A Genuinely Very Long Drug Name Indeed'),
    ];
    expect(steps[0]).toBeLessThanOrEqual(steps[1]);
    expect(steps[1]).toBeLessThanOrEqual(steps[2]);
  });

  it('weights ALL-CAPS text as effectively wider than mixed case of the same length', () => {
    const mixed = 'Magnesium Sulfate Inj';   // same character count as the caps version below
    const caps = 'MAGNESIUM SULFATE INJ';
    // Same length in characters, but ALL-CAPS should never resolve to a SMALLER step (bigger
    // text) than the mixed-case version of an identical-length string.
    expect(titleSizeStep(caps)).toBeGreaterThanOrEqual(titleSizeStep(mixed));
  });

  it('stays within the documented 0-7 range', () => {
    expect(titleSizeStep('')).toBeGreaterThanOrEqual(0);
    expect(titleSizeStep('x'.repeat(200))).toBe(7);
  });

  it('steps down further (not stuck at a 9pt floor) for a genuinely long HIGH ALERT-style name', () => {
    // Regression guard: a name this long used to hit the old step-5 ceiling (the smallest size
    // the old 6-step scale had) and still overflow the print label's single forced line — now
    // it should land on one of the two newer, smaller steps instead of maxing out there.
    const longHighAlertName = 'Norepinephrine (Levophed) 1 mg./ml Amphule 4 mL injection';
    expect(titleSizeStep(longHighAlertName)).toBeGreaterThan(5);
  });
});

describe('ABBREV-Full name → ABBREV + strength (even-looking shelf labels)', () => {
  it('uses ABBREV + strength only when the full name is long enough to print smaller than the other labels', () => {
    expect(shortLabelName('HCTZ-HYDROCHLOROTHIAZIDE 25 mg.')).toBe('HCTZ 25 mg');
    expect(shortLabelName('HCTZ-Hydrochlorothiazide 25 mg')).toBe('HCTZ 25 mg');
    expect(shortLabelName('DMPA-MEDROXYPROGESTERONE ACETATE 150 mg')).toBe('DMPA 150 mg');
    expect(shortLabelName('ERIG-Rabies Immunoglobulin 400U/2ml')).toBe('ERIG 400U/2ml');
  });
  it('keeps the FULL name whenever it prints at a normal size (abbreviation is only a fallback)', () => {
    expect(shortLabelName('CPZ-CHLORPROMAZINE 100 mg. เม็ด')).toBe('CPZ-CHLORPROMAZINE 100 mg');
    expect(shortLabelName('PTU-PROPYLTHIOURACIL 50 mg')).toBe('PTU-PROPYLTHIOURACIL 50 mg');
    expect(shortLabelName('PZA-PYRAZINAMIDE 500 mg')).toBe('PZA-PYRAZINAMIDE 500 mg');
  });
  it('never collapses a brand or a short/non-initialism prefix (the active ingredient must stay visible)', () => {
    expect(shortLabelName('CONCON-SALICYLIC ACID+LACTIC ACID . 15 ml')).toContain('SALICYLIC');
    expect(shortLabelName('Plavix-Clopidogel 75 mg')).toContain('Clopidogrel');
    expect(shortLabelName('GPO-VIR 200+150+30 mg')).toContain('GPO-VIR');
    expect(shortLabelName('Proluton-HYDROXYPROGESTERONE CAPROATE 250 mg')).toContain('HYDROXYPROGESTERONE');
    expect(shortLabelName('ZOCOR-SIMVASTATIN 20 mg')).toContain('SIMVASTATIN');
  });
  it('keeps names without a strength untouched', () => {
    expect(shortLabelName('SOFRA-TULLE')).toBe('SOFRA-TULLE');
  });
});

describe('formulary admin notes / stray quotes are not printed on the shelf label', () => {
  it('drops "refer back", "เฉพาะราย" and typing quotes but keeps name + strength', () => {
    expect(shortLabelName('Enoxaparin ยา refer back 60 mg')).toBe('Enoxaparin 60 mg');
    expect(shortLabelName('PANTOPRAZOLE refer back 40 mg')).toBe('PANTOPRAZOLE 40 mg');
    expect(shortLabelName('Oseltamivir เฉพาะราย 10 mg./ml. ซีซี')).toContain('Oseltamivir 10 mg');
    expect(shortLabelName('"ANTIVENUM SERA,COBRA neut 0.6 "')).not.toContain('"');
  });
});

describe('generic name first: known brand names are dropped from the label', () => {
  it('generic-brand and brand-generic both end up as generic + strength', () => {
    expect(shortLabelName('HYDRALAZINE-Apresoline - PL 25 mg เม็ด')).toBe('HYDRALAZINE 25 mg');
    expect(shortLabelName('levothyroxine-Elthroxin - PL 0.1 mg. เม็ด')).toBe('levothyroxine 0.1 mg');
    expect(shortLabelName('Plavix-Clopidogel 75 mg. เม็ด')).toBe('Clopidogrel 75 mg');
    expect(shortLabelName('ATArax-Hydroxyzine  SYR 10 mg. ขวด (60 ml.)')).toBe('Hydroxyzine SYR 10 mg');
    expect(shortLabelName('Proluton-HYDROXYPROGESTERONE CAPROATE 250 mg. Amphule')).toBe('HYDROXYPROGESTERONE CAPROATE 250 mg');
  });
  it('never touches an unknown hyphenated name (no guessing which part is the generic)', () => {
    expect(shortLabelName('Foobarzine-Quuxistan Longname 25 mg')).toBe('Foobarzine-Quuxistan Longname 25 mg');
  });
});

describe('shortLabelName — words that are not the drug name (live shelf-label review, 3.346.4)', () => {
  const cases: [string, string][] = [
    ['Acyclovir/Zocovin - PL 400 mg. เม็ด', 'Acyclovir 400 mg'],
    ['Ciprofloxacin/CIPROCEP 500 mg. เม็ด', 'Ciprofloxacin 500 mg'],
    ['Gabapentin - DUE 300 mg แค็บซูล', 'Gabapentin 300 mg'],
    ['Azithromycin- DUE 250 mg เม็ด', 'Azithromycin 250 mg'],
    ['TOLPERISONE - NED 50 mg. เม็ด', 'TOLPERISONE 50 mg'],
    ['Clotrimazole Troche-อม 10 mg. เม็ด', 'Clotrimazole Troche 10 mg'], // the form word stays (lozenge ≠ cream/vaginal), the Thai "อม" that repeats it goes
    ['Hydroxyzine - ATARAX 10 mg. เม็ด', 'Hydroxyzine 10 mg'],
    ['Lopinavir/Ritonavir - Kaletra (ยาโครงการ) 200+50 mg. เม็ด', 'Lopinavir/Ritonavir 200+50 mg'],
    ['Lamivudine - 3TC (ยาโครงการ) 150 mg. เม็ด', 'Lamivudine 150 mg'],
    ['DTG/3TC/TDF (TLD) ยาโครงการ 50/300/300 mg เม็ด', 'DTG/3TC/TDF 50/300/300 mg'], // 3TC inside a combination is a real part of the name
    ['CONCON-SALICYLIC ACID+LACTIC ACID . ขวด (15 ml.)', 'SALICYLIC ACID+LACTIC ACID 15 ml'],
    ['TRIAMCINOLONE ORAL PASTE - KENALOG 0.1 % ซอง (1 g.)', 'TRIAMCINOLONE ORAL PASTE 0.1 %'],
    ['20 mg.ENALAPRIL 20 MG เม็ด', 'ENALAPRIL 20 MG'],
    ['ALCOHOL 70% 70 % ขวด (60 ml.)', 'ALCOHOL 70%'],
    ['ERIG-Rabies Immunoglobulin 400U/2ml 400 U/2ml vial (2 ml)', 'ERIG 400U/2ml'],
    ['Perphenazine- PL 8 mg. เม็ด', 'Perphenazine 8 mg'],
    ['Simethicone (Air-X) new 80 mg เม็ด', 'Simethicone 80 mg'],
    ['simeTHICONE SUS. 40 mg/0.6 ml ขวด', 'simeTHICONE 40 mg/0.6 ml'],
    ['Hyoscine syr (Buscopan) 5 mg./5ml. ขวด (30 ml.)', 'Hyoscine 5 mg./5ml'],
    ['Chlorhexidine mouth wash 180 ml ขวด', 'Chlorhexidine 180 ml'],
    ['ยาแคปซูลห้าราก 300 mg. แค็บซูล', 'ยาห้าราก 300 mg'],
    ['VITAMIN B6 - PL 50 mg. เม็ด', 'VITAMIN B6 50 mg'], // a digit glued to the name stays glued
    ['VITAMIN K1 - PL 1 mg. Amphule', 'VITAMIN K1 1 mg'],
  ];
  it.each(cases)('%s → %s', (raw, want) => expect(shortLabelName(raw)).toBe(want));
  it('keeps a form word that is the only thing telling two same-strength items apart', () => {
    expect(shortLabelName('ATArax-Hydroxyzine  SYR 10 mg. ขวด (60 ml.)')).toBe('Hydroxyzine SYR 10 mg');
  });
});

describe('shortLabelName — spelling and leftovers (label review part 2, 3.346.6)', () => {
  const cases: [string, string][] = [
    ['CEFTRIAZONE(CEF-3) - PL 1 g. Vial', 'CEFTRIAXONE 1 g'],
    ['Ethambutal - PL 500 mg. เม็ด', 'Ethambutol 500 mg'],
    ['Guafenesin (GG) เม็ด - PL 100 mg. เม็ด', 'Guaifenesin 100 mg'],
    ['NORETHISTERON(PRIMOLUT-N) 5 mg. เม็ด', 'NORETHISTERONE 5 mg'],
    ['Plavix-Clopidogel 75 mg. เม็ด', 'Clopidogrel 75 mg'],
    ['Whitfield s ointment 6.0+3.0 % หลอด (15 g.)', "Whitfield's 6.0+3.0 %"],
    ['Seretide accuhaler 60 dose - PL 50/250 mcg./dos หลอด(60 dose)', 'Seretide accuhaler 60 dose 50/250 mcg./dose'],
    ['berODUAL MDI(Ipratropium+Fenoterol) 20+50 mcg. ขวด MDI (200 dose)', 'berODUAL MDI 20+50 mcg'],
    ['Salbutamol MDI (ventolin MDI) - PL 100 mcg./dose ขวด MDI (200 dose)', 'Salbutamol MDI 100 mcg./dose'],
    ['vitamin B complex - PL mg. เม็ด', 'vitamin B complex'],
    ['Anoro ellipta inhaler 62.5+25 30 dose/กล่อง', 'Anoro ellipta 62.5+25'],
  ];
  it.each(cases)('%s → %s', (raw, want) => expect(shortLabelName(raw)).toBe(want));
  it('a correctly spelled name is never touched', () => {
    expect(shortLabelName('Ceftriaxone 1 g. Vial')).toBe('Ceftriaxone 1 g');
    expect(shortLabelName('Clopidogrel 75 mg. เม็ด')).toBe('Clopidogrel 75 mg');
  });
});
