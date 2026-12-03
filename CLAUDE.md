# CLAUDE.md

## Lancer les tests (Windows) — IMPORTANT

Le répertoire de travail est souvent fourni en minuscules (`c:\Users\...`). Sous Windows, vitest charge alors deux fois le même module (une fois via `c:/`, une fois via `C:/`), ce qui casse les tests (instances/mocks dupliqués).

**Toujours lancer vitest depuis un chemin avec la lettre de lecteur en MAJUSCULE :**

```bash
cd "C:/Users/marcb/Projet/501e-site/apps/api" && npx vitest run
```

```powershell
Set-Location "C:\Users\marcb\Projet\501e-site\apps\api"; npx vitest run
```

Ne jamais lancer `npm test` / `npx vitest` depuis le cwd par défaut en `c:\...`.
