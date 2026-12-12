import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { disposeObject } from '../src/scene/gl';

describe('disposeObject', () => {
  it('بيتلف الهندسة والمواد ما عدا المادة المحفوظة', () => {
    const keep = new THREE.MeshBasicMaterial();
    const other = new THREE.MeshBasicMaterial();
    const g = new THREE.BufferGeometry();
    const root = new THREE.Group();
    root.add(new THREE.Mesh(g, keep), new THREE.Mesh(new THREE.BufferGeometry(), [other, keep]));
    const events: string[] = [];
    keep.addEventListener('dispose', () => events.push('keep'));
    other.addEventListener('dispose', () => events.push('other'));
    g.addEventListener('dispose', () => events.push('geometry'));
    disposeObject(root, keep);
    expect(events.sort()).toEqual(['geometry', 'other']);
  });

  it('بدون مادة محفوظة بيتلف كل شي', () => {
    const m = new THREE.MeshBasicMaterial();
    let n = 0;
    m.addEventListener('dispose', () => n++);
    disposeObject(new THREE.Mesh(new THREE.BufferGeometry(), m));
    expect(n).toBe(1);
  });
});
