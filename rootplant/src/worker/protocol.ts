import type { Bundle, Scenario, ValidationReport } from '../core/types.ts';

export type WorkerRequest =
  | {
      id: string;
      type: 'plant';
      scenario: Scenario;
      seed: number;
      generatorVersion: string;
      includeTwin?: boolean;
    }
  | {
      id: string;
      type: 'generate_tests';
      scenario: Scenario;
      generatorVersion: string;
    }
  | {
      id: string;
      type: 'validate_files';
      files: Record<string, string>;
    }
  | {
      id: string;
      type: 'validate_zip';
      zipBytes: Uint8Array;
    };

export interface PlantResultPayload {
  bundle: Bundle;
  zipBytes: Uint8Array;
  validation: ValidationReport;
  elapsedMs: number;
}

export interface TestSuitePayload {
  name: string;
  zipBytes: Uint8Array;
  bundles: number;
  passedChecks: boolean;
  panelPrecisionOnControl: number | null;
  elapsedMs: number;
}

export type WorkerResponse =
  | {
      id: string;
      ok: true;
      type: 'plant';
      payload: PlantResultPayload;
    }
  | {
      id: string;
      ok: true;
      type: 'generate_tests';
      payload: TestSuitePayload;
    }
  | {
      id: string;
      ok: true;
      type: 'validate';
      payload: ValidationReport;
    }
  | {
      id: string;
      ok: false;
      error: string;
    };
