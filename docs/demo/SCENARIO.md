# Démonstration d’Herbarium

Le film suit une candidature fictive pour un stage en cybersécurité chez Suncor à Ottawa pendant 43 secondes. Le lecteur choisit la version française ou anglaise selon la langue du site. Les deux MP4 contiennent une bande-son stéréo. La lecture automatique démarre en sourdine. Le bouton « Activer le son » lance la musique et les bruitages.

## Déroulé

| Temps | Plan |
| --- | --- |
| 0:00 | La fiche fleurie donne un aperçu du résultat. |
| 0:03 | On saisit Suncor et le poste à Ottawa, puis on choisit le type « À l’étranger ». |
| 0:07 | On sélectionne le CV cybersécurité et on ajoute la fiche à l’herbier. |
| 0:12 | Dix jours plus tard, la vue d’ensemble signale une relance à faire aujourd’hui. |
| 0:17 | Après avoir relancé Suncor, on passe la fiche au statut Relancée. |
| 0:21 | Un exemple montre comment demander à Claude de noter un entretien via MCP. |
| 0:26 | L’historique attribue la mise à jour à Claude et la plante fleurit. |
| 0:31 | La liste compare les postes, les statuts, les CV et les dates de relance. |
| 0:35 | Le filtre Entretien isole les fiches de Suncor, Shopify, Thales et CGI. |
| 0:40 | La fiche revient sur la couverture pour boucler le film. |

Les neuf repères du lecteur sont définis dans `src/components/demo-video.tsx` et leurs libellés dans `src/lib/i18n/dictionaries.ts`.

## Refaire les exports

Prérequis pour la capture locale avec Node.js 22 ou plus récent et Microsoft Edge installé. Depuis la racine du dépôt, après avoir installé les dépendances de l’application avec `npm ci`, lancer les commandes suivantes.

```sh
npm ci --prefix scripts/film
node scripts/record-demo.mjs
npm run demo
```

La variable `BROWSER_CHANNEL=chrome` permet d’utiliser Google Chrome s’il est installé. Pour retravailler le montage après la capture, lancer `npm --prefix scripts/film run dev`. Pour exporter à nouveau sans refaire la capture, lancer `npm --prefix scripts/film run render`, puis `npm run demo`.

- `scripts/film/capture.mjs` enregistre dans Edge les composants du formulaire, de la vue d’ensemble, de la fiche et de la liste des candidatures en triple résolution. Le moteur WebGL de l’application peint la plante en 24 étapes.
- `scripts/film/fixture.jsx` fournit des données fictives en mémoire. La capture fonctionne hors ligne, sans compte, sans base et sans clé. Le dialogue avec Claude, les menus déroulants et le pointeur sont animés au montage. Aucun appel MCP réel n’est effectué.
- `scripts/film/src/Composition.tsx` assemble les plans. Après une modification de la mise en page, vérifier les cadrages et la position du pointeur dans Remotion Studio.
- `scripts/demo-sound.mjs` synthétise localement la musique originale et les bruitages. La commande `npm run demo` ajoute la piste AAC aux quatre MP4 après le rendu. Pour ajuster la musique sans réencoder les images, modifier ce script puis lancer `npm run demo:audio` une fois les quatre MP4 disponibles.
- Les masters locaux de 1 600 × 1 000 pixels à 30 images/s restent dans `docs/demo`. Les fichiers publiables sont les deux MP4 H.264 de 1 280 × 800 pixels, leurs affiches WebP dans `public/demo` et l’extrait GIF du README dans `docs/demo`.
