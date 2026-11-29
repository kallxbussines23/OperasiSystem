import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
const firebaseConfig = {
  apiKey: "AIzaSyDR0gkIcf55shN1ZMsG7vdz5kjm5dcacwQ",
  authDomain: "nexos-5ca09.firebaseapp.com",
  databaseURL: "https://nexos-5ca09-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "nexos-5ca09",
  storageBucket: "nexos-5ca09.firebasestorage.app",
  messagingSenderId: "64113423097",
  appId: "1:64113423097:web:2431e5745e628362bc2828"
};
export const auth = getAuth(initializeApp(firebaseConfig));
