// Drugs the warehouse hands over in one large container that is divided into small bottles here. The app counts the small bottles (that is what HOSxP
// dispenses), the requisition asks for the large one, and how many bottles are still undivided is not in the app. So the app never works out a quantity
// for these on a requisition: the line is printed for writing by hand, in the warehouse's unit, and a slip asks how many bottles were filled.
export const WAREHOUSE_BULK: Readonly<Record<string, { unit: string; strength?: string }>> = {
  M271: { unit: 'ขวด (5 ลิตร)', strength: '4 %' }, // Hibiscrub, 30 ml here
  M387: { unit: 'ขวด (450 ml)', strength: '' }, // olive oil, 30 ml here
  M536: { unit: 'ขวด (100 ml)' }, // Xylocaine viscous
};
