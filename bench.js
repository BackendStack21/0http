const httpNext = require('./index')
const httpPrevious = require('0http')

function getReqObject (url) {
  const req = {}
  req.method = 'GET'
  req.url = url

  return req
}

function getResObject () {
  const res = {}
  res.statusCode = null
  res.setHeader = () => {}
  res.writeHead = () => {}
  res.end = () => {}
  return res
}

function setupRouter (router, child) {
  router.use((req, res, next) => {
    return next()
  })

  router.get('/', (req, res) => {
    return res.end('OK')
  })
  // Nested router that hands control back to the parent
  child.get('/child', (req, res, next) => next())
  router.use('/nested', child, (req, res) => res.end('OK'))
  router.get('/:id', (req, res) => {
    return res.end(req.params.id)
  })
  router.get('/:id/error', () => {
    throw new Error('Error')
  })
}

const { router } = httpNext({
  cacheSize: 0,
  id: '/'
})
setupRouter(router, require('./lib/router/sequential')({ cacheSize: 0 }))

const { router: routerPrevious } = httpPrevious({
  cacheSize: 0
})
setupRouter(routerPrevious, httpPrevious({ cacheSize: 0 }).router)

const { router: routerTrie } = httpNext({
  router: require('./lib/router/trie')({ id: '/' })
})
setupRouter(routerTrie, require('./lib/router/trie')())

import('mitata').then(({ run, bench, group }) => {
  group('Routers', () => {
    bench('Next Router Static URL', () => {
      const req = getReqObject('/')
      const res = getResObject()

      router.lookup(req, res)
    }).gc('inner')
    bench('Previous Router Static URL', () => {
      const req = getReqObject('/')
      const res = getResObject()

      routerPrevious.lookup(req, res)
    }).gc('inner')
    bench('Trie Router Static URL', () => {
      const req = getReqObject('/')
      const res = getResObject()

      routerTrie.lookup(req, res)
    }).gc('inner')
    bench('Next Router Nested Return URL', () => {
      const req = getReqObject('/nested/child')
      const res = getResObject()

      router.lookup(req, res)
    }).gc('inner')
    bench('Previous Router Nested Return URL', () => {
      const req = getReqObject('/nested/child')
      const res = getResObject()

      routerPrevious.lookup(req, res)
    }).gc('inner')
    bench('Trie Router Nested Return URL', () => {
      const req = getReqObject('/nested/child')
      const res = getResObject()

      routerTrie.lookup(req, res)
    }).gc('inner')
    bench('Next Router Parameter URL', () => {
      const req = getReqObject('/0')
      const res = getResObject()

      router.lookup(req, res)
    }).gc('inner')
    bench('Previous Router Parameter URL', () => {
      const req = getReqObject('/0')
      const res = getResObject()

      routerPrevious.lookup(req, res)
    }).gc('inner')
    bench('Trie Router Parameter URL', () => {
      const req = getReqObject('/0')
      const res = getResObject()

      routerTrie.lookup(req, res)
    }).gc('inner')
    bench('Next Router Not Found URL', () => {
      const req = getReqObject('/0/404')
      const res = getResObject()

      router.lookup(req, res)
    }).gc('inner')
    bench('Previous Router Not Found URL', () => {
      const req = getReqObject('/0/404')
      const res = getResObject()

      routerPrevious.lookup(req, res)
    }).gc('inner')
    bench('Trie Router Not Found URL', () => {
      const req = getReqObject('/0/404')
      const res = getResObject()

      routerTrie.lookup(req, res)
    }).gc('inner')
    bench('Next Router Error URL', () => {
      const req = getReqObject('/0/error')
      const res = getResObject()

      router.lookup(req, res)
    }).gc('inner')
    bench('Previous Router Error URL', () => {
      const req = getReqObject('/0/error')
      const res = getResObject()

      routerPrevious.lookup(req, res)
    }).gc('inner')
    bench('Trie Router Error URL', () => {
      const req = getReqObject('/0/error')
      const res = getResObject()

      routerTrie.lookup(req, res)
    }).gc('inner')
  })

  run({
    silent: false,
    avg: true,
    json: false,
    colors: true,
    min_max: false,
    percentiles: false
  })
})
