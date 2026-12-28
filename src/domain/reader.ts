import type { Day, Lang } from './dates.ts'

/** Where a value came from in the enquiry: start and end position in the original text. */
export type Span = [start: number, end: number]

/**
 * stated: written in the text. worked_out: follows from the text, but the desk should glance at it.
 * unclear: something is written, but it can mean more than one thing. missing: not in the text.
 */
export type FactState = 'stated' | 'worked_out' | 'unclear' | 'missing'

export interface Fact<T> {
  value: T | null
  state: FactState
  spans: Span[]
}

export interface SiteFact {
  place: string
  label: string
  people: number | null
}

export type QuestionCode =
  | 'people' | 'people_range' | 'people_conflict'
  | 'arrival' | 'arrival_vague' | 'arrival_confirm' | 'arrival_past' | 'date_order' | 'weekday_mismatch'
  | 'departure' | 'departure_vague' | 'departure_conflict'
  | 'site' | 'site_unknown' | 'site_address' | 'sites_people'
  | 'vehicles' | 'vehicles_unclear' | 'big_vehicle'
  | 'invoice_sites' | 'single_rooms' | 'pets'

export interface Question {
  code: QuestionCode
  /** True when no offer can be sent before the answer is known. */
  blocking: boolean
  detail?: string
}

export interface Reading {
  lang: Lang
  people: Fact<number>
  arrival: Fact<Day>
  departure: Fact<Day>
  sites: Fact<SiteFact[]>
  vehicles: Fact<number>
  splitInvoices: Fact<boolean>
  reference: Fact<string>
  questions: Question[]
}

export interface ReaderInput {
  text: string
  /** Relative words such as "Monday" are counted from this day. */
  receivedOn: Day
}

/** The one contract for reading an enquiry. Rules are the default, a model could be another version. */
export interface EnquiryReader {
  readonly name: string
  read(input: ReaderInput): Promise<Reading>
}
