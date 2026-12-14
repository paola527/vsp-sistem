import React, { useRef, useEffect } from "react";
import {Menu,Hand, X} from "lucide-react";
import {paint, marks} from "../helpers/comunityCp16Globe";
import styles from "./cp-ui-16.module.css";

const origin = "https://vsp-sistem-bridge-stage.onrender.com";
export default function ComunityAccess() {
 const globe=useRef<HTMLCanvasElement>(null), menu=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(globe.current)return paint(globe.current)},[]);
 return <div className={styles.entry}>
  <title>COMUNITY VSP® · CP-UI-16</title>
  <div className={styles.top}>
   <div><strong>COMUNITY <b>VSP</b><sup>®</sup></strong><small>La herramienta de los Community Managers</small></div>
   <button type="button" aria-label="Menú" onClick={()=>menu.current?.showModal()}><Menu size={29}/></button>
  </div>
  <div className={styles.body}>
   <canvas ref={globe} width={500} height={500} role="img" aria-label="Planeta digital en movimiento"/>
   <a className={styles.cta} href={origin+"/cp-ui-16#acceso"} target="_blank" rel="noopener noreferrer"><Hand size={28}/>Regístrate o ingresa</a>
   <strong>Publica en tus redes sociales</strong>
   <div className={styles.social}>{marks.map(([key,path,color])=><svg role="img" aria-label={key} key={key} width={44} height={44} viewBox="0 0 24 24"><path fill={color} d={path}/></svg>)}</div>
  </div>
  <dialog ref={menu}>
   <button type="button" aria-label="Cerrar" onClick={()=>menu.current?.close()}><X/></button>
   <a href={origin+"/privacy.html"} target="_blank" rel="noopener noreferrer">Aviso de privacidad</a>
   <a href={origin+"/terms.html"} target="_blank" rel="noopener noreferrer">Términos</a>
   <details><summary>Ayuda y soporte</summary>Ingresa y autoriza una cuenta en Redes. Si necesitas ayuda contacta al administrador de tu cuenta.</details>
   <details><summary>Acerca de</summary>COMUNITY VSP® · CP-UI-16 · STAGE</details>
  </dialog>
 </div>;
}