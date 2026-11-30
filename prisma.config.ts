import { config } from 'dotenv'

// Load environment variables
config()

export default {
    datasource: {
        url:
            process.env.NODE_ENV === 'production'
                ? process.env.DATABASE_URL
                : process.env.DATABASE_URL_APP,
    },
}
