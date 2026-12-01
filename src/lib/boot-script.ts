import { THEME_KEY } from '@/lib/theme';

/** Nom sous lequel l'invitation à installer, reçue très tôt, est mise de côté. */
export const INSTALL_PROMPT_KEY = '__qpInstallPrompt';
export const INSTALL_PROMPT_EVENT = 'qp-install-available';

/**
 * Exécuté avant le premier affichage :
 *  1. applique le thème choisi, pour éviter un éclair clair en mode sombre ;
 *  2. retient l'invitation d'installation du navigateur, qui peut arriver avant
 *     que l'application soit prête à l'écouter.
 */
export const BOOT_SCRIPT = `(function(){
try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.${INSTALL_PROMPT_KEY}=e;window.dispatchEvent(new Event('${INSTALL_PROMPT_EVENT}'))});
})()`;
