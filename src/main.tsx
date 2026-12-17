import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/besley';
import { render } from 'preact';
import { demoData } from './lib/demo';
import { load } from './lib/store';
import './styles.css';
import { BankApp } from './ui/app';

const demo = import.meta.env.MODE === 'demo';
render(<BankApp banner={demo ? <p class="demo">Sample data. Nothing you enter here is saved.</p> : undefined} />, document.getElementById('app')!);
void load(demo ? demoData() : undefined);
