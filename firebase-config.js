// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCMNNFW65anoUw8enDaEopp3SKfON7TJOY",
  authDomain: "nba-hub-xyz-lk.firebaseapp.com",
  databaseURL: "https://nba-hub-xyz-lk-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "nba-hub-xyz-lk",
  storageBucket: "nba-hub-xyz-lk.firebasestorage.app",
  messagingSenderId: "57298218815",
  appId: "1:57298218815:web:53fcbbe69f9175ec542d8a",
  measurementId: "G-1NN3887D7C"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
