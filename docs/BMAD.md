# BMAD dans Kinesis

BMAD Method **6.12.4**, version stable, installé localement pour **Claude Code et
Codex**, avec les modules `core` et `bmm` et sans les anciens alias de compatibilité.
Source : https://github.com/bmad-code-org/BMAD-METHOD (documentation stable : branche V6.12).

Les 29 skills `bmad-*` sont dans `.agents/skills/` ; Claude les lit via la jonction
`.claude/skills/`. Les ressources et scripts sont dans `_bmad/`. Node/npm et `uv`
doivent être disponibles ; les scripts Python exigent Python 3.11 au minimum.

## Utiliser

Ouvrir une nouvelle session dans ce dépôt pour actualiser la liste des skills.
Demander « utilise bmad-help » pour être orienté, ou « utilise bmad-build pour… »
pour une modification concrète. Dans Claude Code, les skills peuvent aussi être
invoqués avec `/bmad-help` ou `/bmad-build` ; dans Codex, avec `$bmad-help` ou
`$bmad-build`.

`AGENTS.md`, les skills Kinesis et la feuille de route restent le contrat du projet.
L'installation n'engage aucune nouvelle étape de développement. Les documents
produits vont dans `docs/bmad/` ; les connaissances existantes restent dans `docs/`.
Échanges et documents sont configurés en français. Les réglages personnels sont
dans `_bmad/config.user.toml` (ignoré par Git) ; les adaptations partagées et durables
vont dans `_bmad/custom/config.toml`.

## Vérifier et réinstaller

Depuis la racine :

```powershell
uv run _bmad/scripts/resolve_config.py --project-root .
node scripts/repo.mjs
```

Pour réinstaller cette même version avec les deux outils :

```powershell
npx --yes bmad-method@6.12.4 install --directory . --modules bmm --tools claude-code,codex --user-name Alan --communication-language French --document-output-language French --output-folder docs/bmad --set core.project_name=Kinesis --set bmm.project_knowledge=docs --no-shims --yes
```

Sur un nouveau clone, créer d'abord la jonction avec `node scripts/repo.mjs --setup`
(également exécuté par `npm install` dans `web/`). Ne pas remplacer cette jonction
par une seconde copie des skills. Les snapshots `_bmad/render/` sont des fichiers
locaux régénérables, ignorés par Git.
