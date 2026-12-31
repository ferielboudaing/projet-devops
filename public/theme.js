'use strict';
// Applique le thème choisi avant l'affichage (évite un flash)
const theme = localStorage.getItem('nova_theme');
if (theme) document.documentElement.dataset.theme = theme;
