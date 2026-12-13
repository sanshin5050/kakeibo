import { render } from 'preact';
import './ui/app.css';
import { App } from './ui/App';
import { createAppServices } from './ui/state';

// Created at startup so the Google Identity Services script preloads before the first click.
const services = createAppServices(import.meta.env);
render(<App services={services} />, document.getElementById('app')!);
