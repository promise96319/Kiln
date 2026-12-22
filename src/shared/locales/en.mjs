// The English dictionary, kept in parts so that each part of the interface has its own file.
import cards from './en-cards.mjs'
import composer from './en-composer.mjs'
import panels from './en-panels.mjs'
import backend from './en-backend.mjs'

/** @type {Record<string, string | ((v: Record<string, any>) => string)>} */
export default { ...backend, ...panels, ...composer, ...cards }
