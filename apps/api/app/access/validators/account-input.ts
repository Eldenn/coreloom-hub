import vine from '@vinejs/vine'

export const saveAccountInput = vine.create({
  email: vine.string().trim().email().maxLength(254),
  // Spaces can be part of a password: it is taken as it is. Coreloom Auth checks the rest.
  password: vine.string().maxLength(256),
  name: vine.string().trim().maxLength(128).nullable().optional(),
})
