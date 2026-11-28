import { OBSERVATIONS } from './observation_records.js';

const archive = document.querySelector('#observationArchive');
const openButton = document.querySelector('#openObservations');
const objectPicker = archive.querySelector('.archive-objects');
const scrollArea = archive.querySelector('.archive-scroll');
const records = new Map(OBSERVATIONS.map(record => [record.id, record]));
let pausedFlight;

function sourceLink(label, url) {
  const link = document.createElement('a');
  link.textContent = label;
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function recordURL(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set('obs', id);
  else url.searchParams.delete('obs');
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

function showRecord(record) {
  archive.querySelector('.archive-object').textContent = record.object;
  archive.querySelector('#archiveHeadline').textContent = record.headline;
  const photo = archive.querySelector('#archiveImage');
  photo.hidden = !record.image;
  if (record.image) {
    photo.alt = record.alt;
    photo.src = record.image;
  } else {
    photo.removeAttribute('src');
    photo.alt = '';
  }
  const imageLink = archive.querySelector('.archive-full-image');
  imageLink.hidden = !record.image;
  if (record.image) imageLink.href = record.image;
  else imageLink.removeAttribute('href');
  archive.querySelector('.archive-caption').textContent = record.caption;
  archive.querySelector('.archive-credit').replaceChildren(
    document.createTextNode(record.credit + ' · '), sourceLink(record.image ? 'Image source' : 'View the original image at Chandra', record.imageSource)
  );
  const data = archive.querySelector('dl');
  data.replaceChildren();
  for (const measurement of record.measurements) {
    const row = document.createElement('div');
    const term = document.createElement('dt'), value = document.createElement('dd');
    term.textContent = measurement.label;
    value.textContent = measurement.value;
    row.append(term, value);
    data.append(row);
  }
  archive.querySelector('.archive-observed').textContent = record.observation;
  archive.querySelector('.archive-inference').textContent = record.inference;
  archive.querySelector('.archive-limit').textContent = record.limit;
  const sources = record.sources.map(source => {
    const item = document.createElement('li');
    item.append(sourceLink(source.label, source.url));
    return item;
  });
  archive.querySelector('.archive-references ul').replaceChildren(...sources);
  for (const button of objectPicker.children) {
    button.setAttribute('aria-pressed', String(button.value === record.id));
  }
  scrollArea.scrollTop = 0;
  recordURL(record.id);
}

for (const record of OBSERVATIONS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.value = record.id;
  button.textContent = record.object;
  button.addEventListener('click', () => showRecord(record));
  objectPicker.append(button);
}

function openArchive(record) {
  const scene = window.agnScene;
  if (scene?.state.mode === 'agn' && scene.flight.getState().playing) {
    pausedFlight = scene.flight;
    pausedFlight.pause('archive');
  }
  showRecord(record);
  archive.showModal();
}

function recordForModel() {
  const mode = window.agnScene?.state.mode || new URLSearchParams(location.search).get('mode') || 'agn';
  let record = OBSERVATIONS.find(entry => entry.modes.includes(mode)) || OBSERVATIONS[0];
  if (mode === 'agn') {
    const region = document.querySelector('#agnRegion').textContent;
    if (/narrow-line|outer nucleus/i.test(region)) record = records.get('ngc4151') || record;
    else if (/dusty torus|parsec-scale nucleus/i.test(region)) record = records.get('ngc1068') || record;
  }
  return record;
}
openButton.addEventListener('click', () => openArchive(recordForModel()));

archive.querySelector('.archive-close').addEventListener('click', () => archive.close());
archive.addEventListener('click', event => {
  if (event.target !== archive) return;
  const bounds = archive.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) archive.close();
});
archive.addEventListener('keydown', event => event.stopPropagation());
archive.addEventListener('close', () => {
  recordURL(null);
  if (pausedFlight && pausedFlight === window.agnScene?.flight && window.agnScene.state.mode === 'agn') {
    pausedFlight.play();
  }
  pausedFlight = undefined;
  openButton.focus({preventScroll:true});
});

const linkedID = new URLSearchParams(location.search).get('obs');
if (linkedID) openArchive(records.get(linkedID) || recordForModel());
