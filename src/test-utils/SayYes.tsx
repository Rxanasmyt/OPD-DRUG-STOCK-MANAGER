// Answers "ยืนยัน" to the question before a save (SaveReview) for tests about what happens after it. The question itself: src/screens/saveReview.test.tsx.
import { useEffect } from 'react';
import { useChrome } from '../store/AppContext';

export function SayYes() {
  const { confirmDialog, respondConfirm } = useChrome(), asked = !!confirmDialog?.review;
  useEffect(() => { if (asked) respondConfirm(true); }, [asked, respondConfirm]);
  return null;
}
