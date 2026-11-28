import type { Trial } from './preferences.ts'

function cell(value: string | number): string {
  if (typeof value === 'number') return String(value).replace('.', ',')
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value
  return /[";\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}

// Une ligne par flotte évaluée. Un point incertain conserve ses effectifs et aucune
// moyenne publiée. Le JSON compagnon garde les graines et les séries recalculables.
export function trialCsv(trial: Trial): string {
  const rows: (string | number)[][] = [['cahier', 'date', 'version', 'candidat', 'durée_s', 'objectif_lignes_h',
    'robots_fixés', 'flotte_testée', 'réplications_non_figées', 'réplications_figées', 'état', 'lignes_h', 'demi_largeur_IC95_lignes_h']]
  const candidates = trial.candidates.filter(c => 'layout' in c)
  trial.verdict.candidates.forEach((candidate, i) => {
    for (const { fleet, decision } of candidate.points) {
      const measured = decision.state === 'converged'
      rows.push([trial.brief.name, trial.date, trial.code, candidates[i].name, trial.protocol.seconds,
        trial.launch.objective ?? '', trial.launch.fleet ?? '', fleet, decision.n, decision.frozen,
        measured ? 'convergé' : decision.state === 'uncertain' ? 'incertain' : 'en cours',
        measured ? decision.mean : '', measured ? decision.half : ''])
    }
  })
  return '\uFEFF' + rows.map(row => row.map(cell).join(';')).join('\r\n') + '\r\n'
}
