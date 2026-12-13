// Shared by the forms, server validation and backup reader.
export const limits = {
  productName: 120,
  category: 48,
  code: 1024,
  reason: 240,
  shopName: 64,
  username: { min: 2, max: 40 },
  password: { min: 10, max: 128 },
  passphrase: { min: 16, max: 256 },
} as const

// The stored signature is a square RGB grid. Existing photos and backups use this layout.
export const gridSide = 10
export const signatureLength = gridSide * gridSide * 3
