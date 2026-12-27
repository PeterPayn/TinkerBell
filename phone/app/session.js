// UI state that more than one module writes. Never saved.
export const session = {
  editingId: null,
  editingLap: null, // id (as text) of the laptop entry whose task line is being rewritten
  editFrom: "", // the text an edit started from: Back cancels only an unchanged edit
  captureTop: [], // transient capture order; view/filter changes restore normal ordering
  composeDue: "", // today | tomorrow | mon | YYYY-MM-DD, for the next line only
  composeImportant: false, // for the next line only; Private stays on like a tag
  popId: null, // the line just added: its tags pop once
  lastSig: "",
  order: { tags: [], persons: [] }, // the scroll line's order: used lately first, then the PC's order; stays put while open
};
