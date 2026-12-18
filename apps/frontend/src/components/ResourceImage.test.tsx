import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResourceImage } from './ResourceImage';
import { DEFAULT_RESOURCE_PICTURE } from './defaultResourcePicture';

describe('ResourceImage', () => {
  it('shows the default picture, named after the resource, when there is no upload', () => {
    render(<ResourceImage name="Laser" />);
    const image = screen.getByRole('img', { name: 'Laser' });
    expect(image).toHaveAttribute('src', DEFAULT_RESOURCE_PICTURE);
  });

  it('shows the uploaded picture when there is one', () => {
    render(<ResourceImage name="Laser" imageFilename="laser.png" />);
    expect(screen.getByRole('img', { name: 'Laser' }).getAttribute('src')).toContain('laser.png');
  });
});
