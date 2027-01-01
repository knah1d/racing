/** One colour per grid slot, easy to tell apart on the minimap. */
export const PAINTS = [0xd8432f, 0x2f7fd8, 0xffc83d, 0x3fae6a, 0xa65fd0, 0xf28a30, 0x35c0c4, 0xe87fae, 0x9a6238, 0xf2eee3];

export const cssPaint = (slot: number) => `#${PAINTS[slot % PAINTS.length].toString(16).padStart(6, '0')}`;
