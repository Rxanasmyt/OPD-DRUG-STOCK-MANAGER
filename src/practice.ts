/** The practice site: the same screens on invented data, at an address of its own (demo/README.md). */
export const PRACTICE = { url: 'https://opd-drug-stock-demo.web.app/', label: 'ลองฝึกใช้งาน', sub: 'ข้อมูลสมมติ ไม่กระทบของจริง' } as const;
/** Inside the practice site itself the link would only open it once more. */
export const inPractice = (): boolean => window.location.origin === new URL(PRACTICE.url).origin;
