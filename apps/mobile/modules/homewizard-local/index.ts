/**
 * The native half of HomeWizard on the home network (APP-498): Bonjour
 * discovery and HTTPS with a pinned certificate, see
 * `ios/HomeWizardLocalModule.swift`. iOS only for now; elsewhere, and in a
 * build without the module, `homeWizardLocal` is null.
 */
import { requireOptionalNativeModule } from 'expo'

export type HomeWizardFound = {
  serial: string
  productType: string
  name: string
  ip: string
  api: 'v1' | 'v2'
}

export type HomeWizardSearch = {
  devices: HomeWizardFound[]
  /** iOS refused the Local Network permission. */
  denied: boolean
}

export type HomeWizardRequest = {
  ip: string
  method: 'GET' | 'POST' | 'DELETE'
  path: string
  token?: string
  body?: string
  /** The paired certificate's SHA-256; left out only while pairing. */
  certificate?: string
  /** While pairing: the serial found, which the certificate must name. */
  serial?: string
  timeoutMs?: number
}

export type HomeWizardResponse = {
  status: number
  body: string
  /** SHA-256 of the certificate the meter showed. */
  certificate: string
}

export type HomeWizardLocal = {
  discover(timeoutMs: number): Promise<HomeWizardSearch>
  request(options: HomeWizardRequest): Promise<HomeWizardResponse>
}

export const homeWizardLocal =
  requireOptionalNativeModule<HomeWizardLocal>('HomeWizardLocal')
