import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

// IS_DEMO is read when services/api loads, so set the flag before requiring the app.
process.env.REACT_APP_DEMO = 'true';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const App = require('./App').default;

test('demo build: sign in with any credentials, then the dashboard loads sample data', async () => {
  localStorage.clear();
  render(<App />);
  expect(screen.getByText(/any username and password work/i)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'reviewer' } });
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'x' } });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
  expect(await screen.findByText(/Riverside \(sample data\)/i, {}, { timeout: 4000 })).toBeInTheDocument();
});
