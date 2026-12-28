/** Work sites and towns the text reader knows. Coordinates are rounded and only good for rough distances. */
export interface Place {
  key: string
  name: string
  lat: number
  lng: number
  /** True when the name is a whole town, so an exact address is still useful. */
  town: boolean
  aliases: string[]
}

export const PLACES: Place[] = [
  { key: 'chemiepark-leuna', name: 'Chemiepark Leuna', lat: 51.31, lng: 12.0, town: false, aliases: ['chemiepark leuna', 'chemical park leuna', 'leuna chemical park', 'leuna chemical site', 'leuna-werke', 'leunawerke', 'chemiestandort leuna', 'industriepark leuna', 'raffinerie leuna', 'leuna refinery', 'leuna plant'] },
  { key: 'leuna', name: 'Leuna', lat: 51.32, lng: 12.01, town: true, aliases: ['leuna'] },
  { key: 'schkopau', name: 'Schkopau', lat: 51.39, lng: 11.97, town: false, aliases: ['schkopau', 'valuepark', 'kraftwerk schkopau'] },
  { key: 'merseburg', name: 'Merseburg', lat: 51.36, lng: 11.99, town: true, aliases: ['merseburg'] },
  { key: 'halle-ost', name: 'Halle Ost (industrial area)', lat: 51.47, lng: 12.04, town: false, aliases: ['halle-ost', 'halle ost', 'star park', 'halle east'] },
  { key: 'halle', name: 'Halle', lat: 51.48, lng: 11.97, town: true, aliases: ['halle (saale)', 'halle/saale', 'halle an der saale', 'halle'] },
  { key: 'airport', name: 'Airport Leipzig/Halle', lat: 51.42, lng: 12.24, town: false, aliases: ['flughafen leipzig/halle', 'flughafen halle/leipzig', 'flughafen leipzig', 'airport leipzig/halle', 'airport leipzig', 'leipzig airport', 'leipzig/halle airport', 'flughafen', 'airport'] },
  { key: 'gvz', name: 'Freight village Leipzig North', lat: 51.41, lng: 12.35, town: false, aliases: ['güterverkehrszentrum', 'gueterverkehrszentrum', 'gvz leipzig', 'gvz', 'freight village', 'leipzig-nord', 'leipzig nord', 'leipzig north', 'north of leipzig'] },
  { key: 'schkeuditz', name: 'Schkeuditz', lat: 51.4, lng: 12.22, town: true, aliases: ['schkeuditz'] },
  { key: 'plagwitz', name: 'Leipzig Plagwitz', lat: 51.33, lng: 12.33, town: false, aliases: ['leipzig-plagwitz', 'leipzig plagwitz', 'plagwitz'] },
  { key: 'hauptbahnhof', name: 'Leipzig main station', lat: 51.345, lng: 12.382, town: false, aliases: ['leipzig hauptbahnhof', 'leipzig hbf', 'leipzig main station', 'leipzig central station'] },
  { key: 'leipzig', name: 'Leipzig', lat: 51.34, lng: 12.37, town: true, aliases: ['leipzig'] },
  { key: 'boehlen', name: 'Böhlen', lat: 51.2, lng: 12.38, town: false, aliases: ['böhlen', 'boehlen', 'lippendorf', 'kraftwerk lippendorf'] },
  { key: 'bitterfeld', name: 'Chemiepark Bitterfeld-Wolfen', lat: 51.64, lng: 12.29, town: false, aliases: ['chemiepark bitterfeld-wolfen', 'chemiepark bitterfeld', 'bitterfeld-wolfen', 'bitterfeld', 'wolfen'] },
  { key: 'delitzsch', name: 'Delitzsch', lat: 51.53, lng: 12.34, town: true, aliases: ['delitzsch'] },
  { key: 'markkleeberg', name: 'Markkleeberg', lat: 51.28, lng: 12.37, town: true, aliases: ['markkleeberg'] },
  { key: 'zeitz', name: 'Zeitz', lat: 51.05, lng: 12.14, town: true, aliases: ['zeitz'] },
  { key: 'weissenfels', name: 'Weißenfels', lat: 51.2, lng: 11.97, town: true, aliases: ['weißenfels', 'weissenfels'] },
]

export const placeByKey = (key: string): Place | undefined => PLACES.find((p) => p.key === key)

export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }, roadFactor: number): number {
  const rad = Math.PI / 180
  const x = Math.sin(((b.lat - a.lat) * rad) / 2)
  const y = Math.sin(((b.lng - a.lng) * rad) / 2)
  const h = x * x + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * y * y
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * roadFactor * 10) / 10
}
