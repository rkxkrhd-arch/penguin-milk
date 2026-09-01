import jenkins.model.Jenkins

// pm은 Hadoop과 데이터 파이프라인도 함께 실행하므로 CI를 한 번에 하나만 실행한다.
def jenkins = Jenkins.get()
jenkins.setNumExecutors(1)
jenkins.save()
