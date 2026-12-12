import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'

const eslintConfig = [
  ...nextCoreWebVitals,
  {
    rules: {
      'react/display-name': 'off',
      'react-hooks/exhaustive-deps': 'off'
    }
  }
]

export default eslintConfig
