pipeline {
    agent {
        docker { image 'python:[=languageVersion]' }
    }

    options {
        skipDefaultCheckout()
    }

    stages {
        stage('Checkout') {
            steps {
                [=steps.checkout[0]]
            }
        }

        stage('Install') {
            steps {
                sh '''
<#list steps.install as line>
                    [=line]
</#list>
                '''
            }
        }
<#if steps.test??>

        stage('Test') {
            steps {
                sh '[=steps.test[0]]'
            }
        }
</#if>
    }
}