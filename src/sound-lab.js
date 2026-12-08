import "./style.css";
import { audio, music, sfx } from "./audio.js";
import { bedCues, effectCues } from "./audio-cues.js";

const $ = (id) => document.getElementById(id);
const modeLabel = { menu: "Menu", lobby: "Lobby", round: "Round", results: "Results" };
const readable = (key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
const action = (container, number, label, play) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn";
  button.textContent = number + ". " + label;
  button.onclick = () => {
    audio.unlock();
    play();
    $("playing").textContent = "Playing " + number + ". " + label;
  };
  $(container).append(button);
};
Object.keys(effectCues).forEach((key, i) => {
  const effect = key.startsWith("react") ? () => sfx.react(key.slice(5).toLowerCase()) : () => sfx[key]();
  action("effects", i + 1, readable(key), effect);
});
Object.keys(bedCues).forEach((key, i) => {
  action("music", Object.keys(effectCues).length + i + 1, modeLabel[key], () => {
    audio.setMusic(true);
    music.set(key);
  });
});
$("volume").value = audio.state.vol * 100;
$("volume").oninput = (event) => audio.setVolume(Number(event.target.value) / 100);
$("muted").checked = audio.state.muted;
$("muted").onchange = (event) => audio.setMuted(event.target.checked);
$("stop").onclick = () => { music.set("off"); $("playing").textContent = "Music stopped."; };
