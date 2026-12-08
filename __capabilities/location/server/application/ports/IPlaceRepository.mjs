/**
 * IPlaceRepository: the household's named places, the source of truth the
 * location store's copies are made from.
 *
 * The document is `{revision, places, retired}`:
 *   - `revision`: a counter raised by every save (the list's etag);
 *   - `places`: domain Places, each with `mirror: {<user>: <store copy id>}`;
 *   - `retired`: `{<user>: [store copy ids]}` still to be deleted from the store.
 * `load` throws when the file exists but cannot be read; an absent file is empty.
 *
 * @module location/application/ports/IPlaceRepository
 */
export class IPlaceRepository {
  /** @returns {{revision: number, places: Object[], retired: Object<string, string[]>}} */
  load() { throw new Error('IPlaceRepository.load must be implemented'); }

  /**
   * Replace the document. Throws when it could not be written.
   * @param {{revision: number, places: Object[], retired: Object<string, string[]>}} _document
   */
  save(_document) { throw new Error('IPlaceRepository.save must be implemented'); }
}
export default IPlaceRepository;
