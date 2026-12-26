import vine from '@vinejs/vine'

export const openSessionInput = vine.create({ code: vine.string().maxLength(32) })
