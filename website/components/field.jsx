import { mountHexField } from '../evangelion/field-canvas';

// The build renders EvaHexField. Only its canvas needs to run in the catalogue.
mountHexField(document.querySelector('#field .eu-atf'), document.querySelector('.catalogue'));
