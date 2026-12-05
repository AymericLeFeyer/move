# Move

Tableau de bord personnel pour se rendre compte de son (manque de) mouvement :

- **Bague Ultrahuman Ring Air** : pas, indice de mouvement, minutes actives, inactivité, sommeil (score, phases, hypnogramme, horaires), récupération, VFC, FC au repos, SpO2, température, VO2 max, et les états/tendances que calcule la bague.
- **Home Assistant** : temps passé hors de chez soi à partir d'une entité `person` (calendrier façon « git graph », frises horaires, séries de jours sans sortir).
- **Poids** saisi à la main, IMC, rappel de pesée (bandeau + notification Home Assistant).
- **Corrélations** entre toutes les mesures (Pearson), avec décalage « activité du jour → nuit suivante ».
- **Analyses Claude** avec un prompt système réglable ; les chiffres envoyés sont consultables avant l'envoi.

Interface façon salle de contrôle (silhouette 3D holographique en three.js), pensée pour ordinateur et téléphone.

## Lancer en local

```bash
npm install
npm run build
npm start            # http://127.0.0.1:3000, sans mot de passe en local
```

Développement : `npm run dev` (serveur) et `npm run dev:web` (interface Vite avec rechargement).

Les jetons (Ultrahuman, Home Assistant, Claude) se saisissent dans **Réglages** et restent dans la base SQLite (`data/move.db`), jamais dans le dépôt.

## Déploiement

Chaque push sur `main` lance `.github/workflows/release.yml` : typecheck, tests, puis image `ghcr.io/aymericlefeyer/move`. La stack Dockhand `move` utilise `docker-compose.yml` ; variables :

| Variable | Rôle |
| --- | --- |
| `MOVE_PASSWORD_HASH` | empreinte du mot de passe (`node server/hash-password.ts`), obligatoire hors localhost |
| `WEB_PORT` | port exposé |
| `PUBLIC_URL` | adresse publique (https → cookies sécurisés) |
| `UH_TOKEN`, `HA_URL`, `HA_TOKEN`, `HA_PERSON`, `ANTHROPIC_API_KEY` | facultatif, l'emportent sur les réglages |

## Notes

- L'API Ultrahuman (`partner.ultrahuman.com/api/v1/partner/daily_metrics`) limite les plages à 7 jours ; Move remonte l'historique une fois, puis synchronise les 7 derniers jours toutes les 30 min.
- L'API ne fournit pas les recommandations textuelles de l'application ; Move affiche les états des contributeurs et les tendances.
- Home Assistant ne garde que quelques jours d'historique : Move relève la présence toutes les 10 min et la conserve.
