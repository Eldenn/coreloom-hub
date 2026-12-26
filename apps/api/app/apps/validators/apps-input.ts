import vine from '@vinejs/vine'

const choice = vine.object({
  settings: vine.record(vine.string().maxLength(4096).nullable()).optional(),
  features: vine.array(vine.string()).optional(),
})

export const installInput = vine.create({ apps: vine.record(choice).optional() })

export const uninstallInput = vine.create({
  data: vine.boolean(),
  unused: vine.boolean(),
})
