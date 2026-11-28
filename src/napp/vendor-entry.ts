import React from "react";
import * as ReactDOMClient from "react-dom/client";

Object.assign(window, {
  __NEXOS_REACT__: React,
  __NEXOS_REACT_DOM_CLIENT__: ReactDOMClient
});
