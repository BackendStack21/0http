const { describe, it } = require('node:test')
const expect = require('chai').expect

describe('0http - Request Processing Priority', () => {
  it('should enable prioRequestsProcessing', (t, done) => {
    const { server } = require('../index')({
      prioRequestsProcessing: true
    })

    expect(server.prioRequestsProcessing).equals(true)
    done()
  })

  it('should disable prioRequestsProcessing', (t, done) => {
    const { server } = require('../index')({
      prioRequestsProcessing: false
    })

    expect(server.prioRequestsProcessing).equals(false)
    done()
  })

  it('should disable prioRequestsProcessing when server is not supported', (t, done) => {
    const { server } = require('../index')({
      prioRequestsProcessing: true,
      server: { on: () => {} }
    })

    expect(server.prioRequestsProcessing).equals(false)
    done()
  })
})
