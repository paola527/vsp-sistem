import React from "react";

// Keep login top-level on the same origin as the existing Secure, HttpOnly cookie.
export default function ComunityAccess() {
  return <>
    <title>COMUNITY VSP® · CP-UI-16</title>
    <iframe title="COMUNITY VSP®" src="https://vsp-sistem-bridge-stage.onrender.com/cp-ui-16"
      style={{ position:"fixed", inset:0, width:"100%", height:"100%", border:0, background:"#122036", zIndex:10 }}
      referrerPolicy="no-referrer" />
  </>;
}
