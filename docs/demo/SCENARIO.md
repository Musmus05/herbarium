# Vidéo de démo : scénario

La vidéo de la page d'accueil et du README dure environ 30 secondes, en anglais, sans son. Elle est tournée automatiquement par `scripts/record-demo.mjs`.

## Refaire la vidéo

Le script joue le scénario dans Edge sans fenêtre, sur un build de production local. Il ajoute un curseur lissé, des effets de clic, des zooms qui suivent l'action, des coupes en fondu à la place des chargements, des légendes et un carton de fin.

```bash
npx supabase start
npm run demo:reset                 # remet les 17 candidatures d'exemple
npm run build && npx next start -p 3100
node scripts/record-demo.mjs       # écrit docs/demo/herbarium-demo.mp4 et affiche les temps des chapitres
npm run demo -- 5 9                # vidéo web, image d'attente, GIF du README (début 5 s, 9 s)
npm run demo:reset                 # efface ce que la vidéo a créé
```

Reportez les temps affichés dans `DEMO_CHAPTERS` (`src/components/demo-video.tsx`). Les noms des chapitres sont dans `landing.demoChapters` (`src/lib/i18n/dictionaries.ts`).

La connexion se fait hors caméra. La clé d'agent créée à l'écran est masquée par une feuille de style ; elle n'apparaît dans aucune image et le script ne l'écrit nulle part. Elle expire au bout d'une heure, comme toutes les clés du compte de démonstration.

## Scénario

| Temps | Chapitre | Action |
|---|---|---|
| 0:00 | **Accueil** | La page d'accueil se peint, léger zoom arrière. |
| 0:03 | **Vue d'ensemble** | Zoom sur la barre « Where your applications stand ». |
| 0:05 | **Nouvelle candidature** | Ticket **New application**. Saisie de `Jardin des Plantes`, `Botany internship`, étiquette **Research**. L'aperçu se peint. Légende « Every application gets its own record ». |
| 0:09 | **En fleur** | Statut **Interview** : la plante fleurit. **Add to herbarium**, puis la fiche créée. |
| 0:15 | **Brancher un agent** | Profil, section **Agents** : clé « Claude », accès lecture et écriture. Légende « New: connect an AI agent (MCP) ». |
| 0:18 | **Claude au travail** | Un vrai client MCP appelle `create_application` (Kew Gardens, Londres), puis `set_status` (entretien). Le journal d'activité se remplit. Légendes « Claude adds an application », « …and moves it to interview ». |
| 0:22 | **Historique signé** | La fiche Kew Gardens : zoom sur l'historique signé « by Claude ». |
| 0:29 | | Carton de fin : « Herbarium », « Track every application. Let your agents help. » |
