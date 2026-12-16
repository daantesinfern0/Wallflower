export const fontPairs = [
  { id: 'lora', heading: 'Lora', body: 'Inter' },
  { id: 'fraunces', heading: 'Fraunces', body: 'DM Sans' },
  { id: 'candara', heading: 'Candara', body: 'Calibri' },
  { id: 'manrope', heading: 'Manrope', body: 'Source Sans 3' }
];

export const defaultFont = fontPairs[0].id;
export const isFont = id => fontPairs.some(pair => pair.id === id);
