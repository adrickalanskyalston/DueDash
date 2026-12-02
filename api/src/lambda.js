import serverless from 'serverless-http'
import app from './index.js'

// AWS Lambda entry — same Express app, wrapped for API Gateway (HTTP API).
export const handler = serverless(app)
