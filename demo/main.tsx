// The practice site: the real app, screen for screen, on an invented database that lives in this page. See demo/README.md.
import '../src/fonts.css';
import '../src/styles.css';
import './demo.css';
import { startPractice } from './store';
import { markPrintedForms, stayHere } from './paper';

startPractice();
markPrintedForms();
stayHere();
void import('./boot'); // after the data is in place
