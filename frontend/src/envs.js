/** The environments every application has, in display order. */
export const ENVS = ['dev', 'qa', 'prod']

export const totalSecrets = (app) => ENVS.reduce((n, e) => n + (app.secretCounts?.[e] ?? 0), 0)
